// ============================================
// CLOUDFLARE GRADER WORKER (Cloudflare Workers AI + AI Gateway)
// ============================================
// Zero-dependency production AI grading worker for Parlour.
// Keeps all AI provider keys and endpoint configurations off the browser client.
//
// Deploy via Cloudflare dashboard (Workers & Pages -> Create -> paste this in)
// or via wrangler. Runs on Cloudflare Workers AI free tier
// (e.g. @cf/meta/llama-3.3-70b-instruct or @cf/meta/llama-3.1-8b-instruct).
//
// Model order, and the story behind it:
// - 2026-09-17: three Llama 8B-class candidates were rejected (deprecated or
//   broken JSON/hallucinated errors); mistral-small-3.1-24b-instruct replaced
//   70B as primary after prompt scale/shape rules were tightened.
// - 2026-12-17 (issue #242): mistral-small-3.1-24b-instruct entered greedy
//   repetition loops on Hungarian essays. Benchmarked gemma-4-26b-a4b-it,
//   llama-3.3-70b-instruct-fp8-fast, and llama-4-scout-17b-16e-instruct on
//   #242 HU sentences + hu-weak + hu-average + es-average. gemma-4-26b-a4b-it
//   won on Hungarian error detection, score separation (hu-weak 55 vs
//   hu-average 85, vs 82/85 for 70B and 78/82 for Scout), clean English JSON,
//   and neuron cost (~37/essay vs ~146 for 70B). It requires
//   chat_template_kwargs.enable_thinking=false or thinking consumes all 1500
//   tokens and leaves choices[0].message.content empty. GRADER_MODEL env var
//   can force a specific model; 5028/5007 falls back to 70B.

const ALLOWED_ORIGINS = [
    'https://gergkar-gif.github.io',
    'https://parlour.me.uk',
    'http://localhost:8131'
];

const MAX_PROMPT_CHARS = 16000;
const MAX_BODY_BYTES = 32768;
const MAX_MESSAGES = 8;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQ = 20;
const UPSTREAM_TIMEOUT_MS = 25000;

const ipBuckets = new Map();

function checkIpRateLimit(request, env) {
    const maxReq = Number(env && env.GRADER_IP_WINDOW_LIMIT) || RATE_LIMIT_MAX_REQ;
    const ip = request.headers.get('cf-connecting-ip')
        || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
        || 'unknown';
    const now = Date.now();
    const cutoff = now - RATE_LIMIT_WINDOW_MS;
    if (ipBuckets.size > 500) {
        for (const [k, list] of ipBuckets.entries()) {
            const kept = list.filter(t => t > cutoff);
            if (kept.length) ipBuckets.set(k, kept);
            else ipBuckets.delete(k);
        }
    }
    const hits = (ipBuckets.get(ip) || []).filter(t => t > cutoff);
    if (hits.length >= maxReq) {
        ipBuckets.set(ip, hits);
        return false;
    }
    hits.push(now);
    ipBuckets.set(ip, hits);
    return true;
}

const CANDIDATE_MODELS = [
    '@cf/google/gemma-4-26b-a4b-it',
    '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
];

function isAllowedOrigin(origin) {
    if (!origin) return false;
    if (ALLOWED_ORIGINS.includes(origin)) return true;
    return /^(https?|capacitor):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin) {
    return {
        'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0],
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Vary': 'Origin'
    };
}

function json(data, status, cors) {
    return new Response(JSON.stringify(data), {
        status: status || 200,
        headers: Object.assign({ 'Content-Type': 'application/json' }, cors)
    });
}

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        const cors = corsHeaders(origin);
        const url = new URL(request.url);

        if (request.method === 'OPTIONS') {
            return new Response(null, { headers: cors });
        }

        if (request.method === 'GET' && url.pathname === '/health') {
            return json({
                status: 'ok',
                service: 'parlour-grader',
                workersAiAvailable: Boolean(env && env.AI)
            }, 200, cors);
        }

        if (request.method !== 'POST') {
            return json({ error: 'Method not allowed' }, 405, cors);
        }

        if (!isAllowedOrigin(origin)) {
            return json({ error: 'Origin not allowed' }, 403, cors);
        }

        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > MAX_BODY_BYTES) {
            return json({ error: 'Request body exceeds maximum length' }, 413, cors);
        }

        let payload;
        try {
            payload = await request.json();
        } catch {
            return json({ error: 'Invalid JSON body' }, 400, cors);
        }
        if (!payload || typeof payload !== 'object') {
            return json({ error: 'Invalid JSON body' }, 400, cors);
        }

        // Support both direct /grade format and standard /v1/chat/completions format
        let prompt = '';
        let messages = [];

        if (payload.messages && Array.isArray(payload.messages)) {
            if (payload.messages.length === 0 || payload.messages.length > MAX_MESSAGES) {
                return json({ error: 'Invalid messages array length' }, 400, cors);
            }
            for (const m of payload.messages) {
                if (!m || typeof m !== 'object' || !ALLOWED_ROLES.has(m.role) || typeof m.content !== 'string') {
                    return json({ error: 'Invalid message entry' }, 400, cors);
                }
            }
            messages = payload.messages.map(m => ({ role: m.role, content: m.content }));
        } else if (typeof payload.prompt === 'string' && payload.prompt.length > 0) {
            prompt = payload.prompt;
            messages = [
                { role: 'system', content: 'You are an expert CEFR-aligned language-learning grader. Return only valid JSON. Never use unescaped double quotes inside JSON string values; use single quotes for quotes, words, or grammatical terms.' },
                { role: 'user', content: prompt }
            ];
        } else {
            return json({ error: 'Missing prompt or messages payload' }, 400, cors);
        }

        const totalChars = messages.reduce((sum, m) => sum + String((m && m.content) || '').length, 0);
        if (totalChars > MAX_PROMPT_CHARS) {
            return json({ error: 'Prompt exceeds maximum length' }, 413, cors);
        }

        if (!checkIpRateLimit(request, env)) {
            return json({
                error: 'Too many grading requests. Please wait a few minutes or continue with local assessment.',
                code: 'RATE_LIMITED'
            }, 429, cors);
        }

        // Check if Cloudflare Workers AI is available in environment
        if (env && env.AI) {
            const modelsToTry = [];
            if (env.GRADER_MODEL) modelsToTry.push(env.GRADER_MODEL);
            modelsToTry.push(...CANDIDATE_MODELS);

            let lastAiError = null;
            for (const m of [...new Set(modelsToTry)]) {
                try {
                    const aiParams = {
                        messages,
                        temperature: 0,
                        max_tokens: 1500
                    };
                    if (m.includes('gemma-4')) {
                        aiParams.chat_template_kwargs = { enable_thinking: false };
                    }
                    const aiResult = await env.AI.run(m, aiParams);

                    const choiceMsg = aiResult && Array.isArray(aiResult.choices) && aiResult.choices[0] && aiResult.choices[0].message;
                    const rawContent = aiResult && aiResult.response != null
                        ? aiResult.response
                        : (choiceMsg && choiceMsg.content != null
                            ? choiceMsg.content
                            : (aiResult && aiResult.content != null ? aiResult.content : ''));
                    const content = typeof rawContent === 'string' ? rawContent : JSON.stringify(rawContent);
                    return json({
                        model: m,
                        choices: [
                            {
                                message: {
                                    role: 'assistant',
                                    content: content
                                }
                            }
                        ]
                    }, 200, cors);
                } catch (aiError) {
                    lastAiError = aiError;
                    const errText = String(aiError).toLowerCase();
                    // If quota exhausted (rate limit / daily neurons exceeded)
                    if (errText.includes('quota') || errText.includes('rate limit') || errText.includes('daily limit') || errText.includes('neurons') || errText.includes('429')) {
                        return json({
                            error: 'Daily AI grading quota exceeded. Local deterministic assessment remains active.',
                            code: 'QUOTA_EXHAUSTED'
                        }, 429, cors);
                    }
                    // If this model is unusable for reasons unrelated to the
                    // grading request itself — doesn't exist (5007) or has
                    // been deprecated (5028) — try the next candidate rather
                    // than failing the whole grading call outright.
                    if (String(aiError).includes('5007') || String(aiError).includes('5028') ||
                        String(aiError).includes('No such model') || String(aiError).includes('deprecated')) {
                        continue;
                    }
                    console.error('Workers AI inference failed:', aiError);
                    return json({ error: 'Workers AI inference failed' }, 500, cors);
                }
            }

            console.error('Workers AI inference failed:', lastAiError);
            return json({ error: 'Workers AI inference failed' }, 500, cors);
        }

        // Fallback: If AI Gateway or Upstream OpenAI endpoint is configured in env
        if (env && (env.AI_GATEWAY_URL || env.OPENAI_COMPATIBLE_URL)) {
            try {
                const upstreamUrl = env.AI_GATEWAY_URL || env.OPENAI_COMPATIBLE_URL;
                const apiKey = env.UPSTREAM_API_KEY || '';
                const fetchOpts = {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {})
                    },
                    body: JSON.stringify({
                        model: env.UPSTREAM_MODEL || 'auto',
                        messages,
                        temperature: 0,
                        max_tokens: 3000,
                        response_format: { type: 'json_object' }
                    })
                };
                if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
                    fetchOpts.signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
                }
                const upstreamRes = await fetch(upstreamUrl, fetchOpts);
                let data;
                try {
                    data = await upstreamRes.json();
                } catch {
                    return json({ error: 'Upstream gateway returned invalid response' }, 502, cors);
                }
                return json(data, upstreamRes.status, cors);
            } catch (upstreamErr) {
                console.error('Upstream gateway error:', upstreamErr);
                return json({ error: 'Upstream gateway error' }, 502, cors);
            }
        }

        return json({
            error: 'No AI provider configured on worker. Bind env.AI (Workers AI) or env.AI_GATEWAY_URL.'
        }, 503, cors);
    }
};
