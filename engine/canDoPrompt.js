// ============================================
// CAN-DO PROMPT & SCAFFOLDING ENGINE
// ============================================
// Transforms CEFR Can-Do descriptors (meta-goals like "I can name all twelve months...")
// into active, natural, learner-ready communicative prompts with role, setting, and scaffolding cues.
// Universal for Spanish, Hungarian, and any Parlour language.

(function (root, factory) {
    const exp = factory();
    if (typeof define === 'function' && define.amd) {
        define([], () => exp);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = exp;
    }
    if (root) {
        root.CanDoPrompt = exp;
    }
    if (typeof global !== 'undefined') {
        global.CanDoPrompt = exp;
    }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : this), function () {
    'use strict';

    /**
     * Clean raw descriptor string: trim, remove leading "I can", "i can", "Can you", trailing punctuation.
     */
    function cleanRawText(text) {
        if (!text) return '';
        return String(text)
            .trim()
            .replace(/^I can\s+/i, '')
            .replace(/^Can you\s+/i, '')
            .replace(/\.+$/, '')
            .trim();
    }

    const DEFAULT_CUES = {
        hu: {
            city: 'Budapest',
            monthsExamples: 'január, február, március...',
            monthInEvent: 'State when an event or your birthday is using -ban / -ben (e.g. "Októberben..." or "Decemberben...")',
            daysExamples: 'hétfő, kedd...',
            dayInEvent: 'Say which day you have an activity or day off (e.g. hétfőn, pénteken)',
            cafeGreeting: 'Polite greeting (Jó napot / Szia)',
            cafeOrder: 'Order a drink or snack (e.g. "Kérek egy kávét és egy tejet")',
            cafeBill: 'Conclude politely or ask for the bill ("Kérem a számlát" / "Köszönöm")',
            restaurantGreeting: 'Greeting and ask for a table or menu',
            restaurantOrder: 'Order food and drink politely ("Kérek egy...")',
            restaurantBill: 'Ask about the bill or thank the staff',
            directionsInterruption: 'Polite interruption (Elnézést / Bocsánat)',
            directionsAsk: 'Ask where a place is (e.g. "Hol van a pályaudvar?")',
            directionsThanks: 'Polite thank you (Köszönöm szépen)'
        },
        es: {
            city: 'Madrid',
            monthsExamples: 'enero, febrero, marzo...',
            monthInEvent: 'State when an event or your birthday is using "en" (e.g. "En octubre..." or "En diciembre...")',
            daysExamples: 'lunes, martes...',
            dayInEvent: 'Say which day you do an activity (e.g. los lunes, los viernes)',
            cafeGreeting: 'Polite greeting (Hola / Buenas tardes)',
            cafeOrder: 'Order a drink or snack (e.g. "Un café con leche, por favor")',
            cafeBill: 'Conclude politely or ask for the bill ("La cuenta, por favor" / "Muchas gracias")',
            restaurantGreeting: 'Greeting and request a table ("Una mesa para dos, por favor")',
            restaurantOrder: 'Order food and drinks ("De primero queremos... y de segundo...")',
            restaurantBill: 'Ask for the bill ("La cuenta, por favor")',
            directionsInterruption: 'Polite opening (Disculpe / Perdón)',
            directionsAsk: 'Ask for directions (e.g. "¿Dónde está la estación de tren?")',
            directionsThanks: 'Thank the person (Muchas gracias)'
        }
    };

    const _customCues = {};

    function _getCues(langCode) {
        if (typeof Lang !== 'undefined' && typeof Lang.canDoCues === 'function') {
            const cues = Lang.canDoCues(langCode);
            if (cues && Object.keys(cues).length > 0) return cues;
        }
        const base = String(langCode || 'es').split('-')[0].toLowerCase();
        return _customCues[base] || DEFAULT_CUES[base] || DEFAULT_CUES.es;
    }

    // Whole-word topic triggers. A scenario template replaces the can-do's own
    // wording, so a trigger must only fire when the can-do really is that
    // situation — bare substrings sent "…where and when the Maya flourished"
    // to street directions and "counties" to counting.
    const TOPIC = {
        months: /\bmonths?\b/,
        days: /\bdays of the week\b|\bweekdays\b/,
        numbers: /\bcount(ing)? (to|from|up|in)\b|\bnumbers (from|to|up)\b|\b(first|ordinal|cardinal) numbers\b/,
        cafe: /\bcaf[eé](?![a-z])|\b(a|order|ordering) coffee\b/,
        restaurant: /\brestaurant\b|\border (food|a meal|a dish)\b|\bwaiter\b/,
        directions: /\b(?!compass )\w+ directions\b|\bway (in|around) town\b|\bask (for )?the way\b/,
        shopping: /\bshop(ping)?\b|\bat the (store|market|shop)\b|\bbuy(ing)? (food|clothes|things|groceries|a ticket|an item)\b/,
        routine: /\broutine\b/,
        family: /\bmy family\b|\bfamily members\b|\b(my|your) relatives\b/,
        hobbies: /\bhobb(y|ies)\b|\bfree time\b|\bweekends?\b(?! schools?)/,
        homeCity: /\bwhere i live\b|\bmy (house|town|city|home|flat|apartment)\b/
    };

    /**
     * Derives a crisp, human-readable card/prompt title without ugly mid-word truncation.
     */
    function extractCleanTitle(rawText) {
        const text = cleanRawText(rawText);
        if (!text) return 'Production Practice';

        // Known high-frequency topic patterns
        const lower = text.toLowerCase();
        if (TOPIC.cafe.test(lower)) return 'At the Café';
        if (TOPIC.months.test(lower)) return 'Months of the Year';
        if (TOPIC.days.test(lower)) return 'Days of the Week';
        if (/\b(this|last|next) week\b/.test(lower)) return 'Time: Weeks & Days';
        if (TOPIC.restaurant.test(lower)) return 'At the Restaurant';
        if (TOPIC.directions.test(lower)) return 'Asking for Directions';
        if (TOPIC.routine.test(lower)) return 'Daily Routine';
        if (/\bgreet\b|\bhello\b/.test(lower)) return 'Greetings & Introductions';
        if (TOPIC.family.test(lower)) return 'Family & Friends';
        if (TOPIC.numbers.test(lower)) return 'Numbers & Counting';
        if (/\bweather\b/.test(lower)) return 'The Weather';
        if (/\bhotel\b|\bcheck-in\b/.test(lower)) return 'At the Hotel';
        if (TOPIC.shopping.test(lower) || /\bclothes\b/.test(lower)) return 'Shopping & Market';

        // If short enough, title-case the cleaned text
        if (text.length <= 32) {
            return text.charAt(0).toUpperCase() + text.slice(1);
        }

        // Extract head clause before connectors: "and say", "and ask", "in order to"
        const connectorMatch = text.match(/^(.*?\b(?:and say|and ask|and describe|in order to|when)\b)/i);
        if (connectorMatch && connectorMatch[1].length < 32) {
            const head = connectorMatch[1].replace(/\b(?:and say|and ask|and describe|in order to|when)\b.*$/i, '').trim();
            if (head.length > 5 && head.length <= 30) {
                return head.charAt(0).toUpperCase() + head.slice(1);
            }
        }

        // Clean cut on word boundary around 28-32 chars
        const words = text.split(/\s+/);
        let title = '';
        for (const w of words) {
            if ((title + ' ' + w).trim().length > 30) break;
            title = (title + ' ' + w).trim();
        }
        if (title.length >= 8) {
            return title.charAt(0).toUpperCase() + title.slice(1);
        }

        return 'Communicative Task';
    }

    /**
     * Formats a raw Can-Do descriptor into an active, scaffolded communicative task.
     *
     * @param {string} canDoText Raw statement (e.g. "I can name all twelve months and say which month something is in.")
     * @param {object} options
     *   - language: e.g. 'Hungarian', 'Spanish' (or Lang.name())
     *   - langCode: e.g. 'hu', 'es'
     *   - modality: 'oral' | 'written'
     *   - level: 'A1', 'A2', etc.
     * @returns {object} { type, title, scenario, prompt, cues, canDo }
     */
    function formatPrompt(canDoText, options) {
        const opts = options || {};
        const langName = opts.language || (typeof Lang !== 'undefined' ? Lang.name() : 'the target language');
        const langCode = (opts.langCode || (typeof Lang !== 'undefined' ? Lang.code() : 'es')).toLowerCase();
        const isOral = opts.modality !== 'written';
        const langCues = _getCues(langCode);
        const cleaned = cleanRawText(canDoText);
        const lower = (canDoText || '').toLowerCase();
        const title = extractCleanTitle(canDoText);

        // -------------------------------------------------------------
        // TYPOLOGY 1: ENUMERATION & INVENTORY (months, days, numbers, colors, lists)
        // -------------------------------------------------------------
        const isMonths = TOPIC.months.test(lower);
        const isDays = TOPIC.days.test(lower);
        const isNumbers = TOPIC.numbers.test(lower);

        if (isMonths) {
            const hasSayWhich = lower.includes('which month') || lower.includes('say which');
            const cues = [
                `Recite the months in order (${langCues.monthsExamples || 'in order...'})`,
                hasSayWhich ? (langCues.monthInEvent || 'State when an event or your birthday is') : 'Say your favorite month'
            ];

            return {
                type: 'enumeration',
                title: title,
                scenario: `Practicing the calendar and time expressions in ${langName}.`,
                prompt: hasSayWhich
                    ? `Say the months of the year in ${langName}, and then state which month your birthday (or an important event) is in.`
                    : `Name the months of the year in ${langName} in order.`,
                cues: cues,
                canDo: canDoText
            };
        }

        if (isDays) {
            const cues = [
                `Say the days of the week in order (${langCues.daysExamples || 'in order...'})`,
                langCues.dayInEvent || 'Say which day you do an activity'
            ];

            return {
                type: 'enumeration',
                title: title,
                scenario: `Practicing weekly schedules and days in ${langName}.`,
                prompt: `Say the days of the week in ${langName}, and state what day you study or work.`,
                cues: cues,
                canDo: canDoText
            };
        }

        if (isNumbers) {
            return {
                type: 'enumeration',
                title: title,
                scenario: `Practicing numbers in ${langName}.`,
                prompt: isOral
                    ? `Count out loud in ${langName}, or state numbers relevant to your everyday life (such as your age, address, or phone number).`
                    : `Write numbers in words in ${langName}, stating your age or simple quantities.`,
                cues: [
                    'Speak the numbers clearly and in correct order',
                    'Use them in a short sentence if possible'
                ],
                canDo: canDoText
            };
        }

        // -------------------------------------------------------------
        // TYPOLOGY 2: SITUATIONAL & TRANSACTIONAL (café, restaurant, shop, directions, ticket)
        // -------------------------------------------------------------
        const isCafe = TOPIC.cafe.test(lower);
        const isRestaurant = TOPIC.restaurant.test(lower);
        const isDirections = TOPIC.directions.test(lower);
        const isShopping = TOPIC.shopping.test(lower);

        if (isCafe) {
            const cues = [
                langCues.cafeGreeting || 'Polite greeting',
                langCues.cafeOrder || 'Order a drink or snack',
                langCues.cafeBill || 'Conclude politely or ask for the bill'
            ];

            return {
                type: 'transaction',
                title: title,
                scenario: `You are at a café in ${langCues.city || 'town'}.`,
                prompt: isOral
                    ? `Order at the café: greet the server, ask politely for a drink and a pastry, and ask for the bill.`
                    : `Write a short interaction at the café: greet the server, order your drink, and ask for the bill.`,
                cues: cues,
                canDo: canDoText
            };
        }

        if (isRestaurant) {
            const cues = [
                langCues.restaurantGreeting || 'Greeting and request a table or menu',
                langCues.restaurantOrder || 'Order food and drink politely',
                langCues.restaurantBill || 'Ask for the bill or thank the staff'
            ];

            return {
                type: 'transaction',
                title: title,
                scenario: `You are dining at a restaurant.`,
                prompt: `Perform a dining interaction in ${langName}: greet the waiter, order your meal and drink, and ask for the check.`,
                cues: cues,
                canDo: canDoText
            };
        }

        if (isDirections) {
            const cues = [
                langCues.directionsInterruption || 'Polite opening / interruption',
                langCues.directionsAsk || 'Ask where a place is',
                langCues.directionsThanks || 'Thank the person politely'
            ];

            return {
                type: 'transaction',
                title: title,
                scenario: `You are in town and need to find your way.`,
                prompt: `Ask someone on the street for directions to a station, hotel, or pharmacy politely, and thank them.`,
                cues: cues,
                canDo: canDoText
            };
        }

        if (isShopping) {
            return {
                type: 'transaction',
                title: title,
                scenario: `You are shopping in a local market or store.`,
                prompt: `Ask for an item you want to buy in ${langName}, ask about the price, and complete the purchase.`,
                cues: [
                    'Polite greeting & state what item you want',
                    'Ask how much it costs',
                    'Pay and say thank you'
                ],
                canDo: canDoText
            };
        }

        // -------------------------------------------------------------
        // TYPOLOGY 3: PERSONAL MONOLOGUE & DAILY LIFE
        // -------------------------------------------------------------
        const isRoutine = TOPIC.routine.test(lower);
        const isFamily = TOPIC.family.test(lower);
        const isHobbies = TOPIC.hobbies.test(lower);
        const isHomeCity = TOPIC.homeCity.test(lower);

        if (isRoutine) {
            return {
                type: 'monologue',
                title: title,
                scenario: `Describing your daily life to a friend in ${langName}.`,
                prompt: `Describe your typical morning or daily routine in ${langName} in 2–3 connected sentences.`,
                cues: [
                    'What time you wake up or get started',
                    'Key activities (breakfast, work, commute)',
                    'How your day finishes'
                ],
                canDo: canDoText
            };
        }

        if (isFamily) {
            return {
                type: 'monologue',
                title: title,
                scenario: `Talking about the people close to you.`,
                prompt: `Talk about your family or friends in ${langName}: mention 2–3 people, their names, and what they do.`,
                cues: [
                    'Introduce family members (brother, sister, parents...)',
                    'Share their names and a detail about each'
                ],
                canDo: canDoText
            };
        }

        if (isHobbies) {
            return {
                type: 'monologue',
                title: title,
                scenario: `Talking about your interests and leisure time.`,
                prompt: `Say what you like to do in your free time or on weekends in ${langName}.`,
                cues: [
                    'Mention 1–2 activities you enjoy',
                    'Say when or how often you do them'
                ],
                canDo: canDoText
            };
        }

        if (isHomeCity) {
            return {
                type: 'monologue',
                title: title,
                scenario: `Describing your surroundings.`,
                prompt: `Describe where you live (your home or town) in ${langName} in 2–3 sentences.`,
                cues: [
                    'State where you live',
                    'Describe 1–2 features (quiet, lively, small, big)'
                ],
                canDo: canDoText
            };
        }

        // -------------------------------------------------------------
        // TYPOLOGY 4: FUNCTIONAL & GRAMMATICAL (Fallback)
        // -------------------------------------------------------------
        let action = cleaned;
        if (/^say\b/i.test(action)) action = action.replace(/^say\b/i, 'Say');
        else if (/^ask\b/i.test(action)) action = action.replace(/^ask\b/i, 'Ask');
        else if (/^use\b/i.test(action)) action = action.replace(/^use\b/i, 'Use');
        else if (/^express\b/i.test(action)) action = action.replace(/^express\b/i, 'Express');
        else if (/^introduce\b/i.test(action)) action = action.replace(/^introduce\b/i, 'Introduce');
        else if (/^describe\b/i.test(action)) action = action.replace(/^describe\b/i, 'Describe');
        else if (/^talk\b/i.test(action)) action = action.replace(/^talk\b/i, 'Talk');
        else if (/^give\b/i.test(action)) action = action.replace(/^give\b/i, 'Give');
        else if (/^complete\b/i.test(action)) action = action.replace(/^complete\b/i, 'Complete');
        else action = action.charAt(0).toUpperCase() + action.slice(1);

        const parts = cleaned.split(/\band\s+/i);
        const cues = parts.length > 1 ? [
            parts[0].charAt(0).toUpperCase() + parts[0].slice(1),
            parts[1].charAt(0).toUpperCase() + parts[1].slice(1)
        ] : [
            'Express the idea clearly and naturally',
            `Use the structures and vocabulary you learned in ${langName}`
        ];

        return {
            type: 'functional',
            title: title,
            scenario: `Put your ${langName} skills into practice for this goal.`,
            prompt: isOral
                ? `In ${langName}, ${(action.charAt(0).toLowerCase() + action.slice(1)).replace(new RegExp('\\s+in ' + langName + '\\b', 'i'), '')}. Speak clearly and naturally.`
                : `In ${langName}, ${(action.charAt(0).toLowerCase() + action.slice(1)).replace(new RegExp('\\s+in ' + langName + '\\b', 'i'), '')}. Write clearly and naturally.`,
            cues: cues,
            canDo: canDoText
        };
    }

    function registerCues(lang, cues) {
        if (lang && cues) _customCues[String(lang).split('-')[0].toLowerCase()] = cues;
    }

    return {
        cleanRawText,
        extractCleanTitle,
        formatPrompt,
        registerCues
    };
});
