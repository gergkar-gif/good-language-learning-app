// ============================================
// LANGUAGE
// ============================================
// Which course the learner is studying. Everything that is per-course — the
// content path, the saved progress, the SRS deck, the voice the app speaks
// with — hangs off this, so adding Hungarian is a matter of filling
// content/hu/ rather than hunting hardcoded paths through the engine.
//
// Deliberately NOT scoped by language: XP and the daily streak. Those record
// that the learner sat down and studied, which is a habit rather than a
// property of one course; splitting them would reset a streak every time
// somebody switched language.
//
// Content ids stay language-relative — a Hungarian lesson is 'lesson.a1.03'
// exactly as the Spanish one is. They never collide, because everything that
// stores them against a learner goes through key(), and everything that
// fetches them goes through content().

const Lang = (function () {
    'use strict';

    const DEFAULT = 'es-latam';
    const SETTING_KEY = 'app_language';

    // Voice tags per course, best first.
    const VOICES = {
        'es-latam': ['es-MX', 'es-US', 'es-419', 'es-CO', 'es-AR', 'es-ES', 'es'],
        'es-es':    ['es-ES', 'es'],
        hu:         ['hu-HU', 'hu'],
        fr:         ['fr-FR', 'fr-CA', 'fr'],
        it:         ['it-IT', 'it'],
        pl:         ['pl-PL', 'pl'],
        cs:         ['cs-CZ', 'cs'],
        sk:         ['sk-SK', 'sk']
    };

    // Course-level names for pickers and track settings
    const COURSE_NAMES = {
        'es-latam': 'Spanish (Latin America)',
        'es-es':    'Spanish (Spain)',
        hu:         'Hungarian',
        fr:         'French',
        it:         'Italian',
        pl:         'Polish',
        cs:         'Czech',
        sk:         'Slovak'
    };

    // Natural language names for learner-facing prompts, exercises, and drills
    const LANGUAGE_NAMES = {
        'es-latam': 'Spanish',
        'es-es':    'Spanish',
        hu:         'Hungarian',
        fr:         'French',
        it:         'Italian',
        pl:         'Polish',
        cs:         'Czech',
        sk:         'Slovak'
    };

    // Courses with real content behind them — what the language picker
    // (My Journey) offers.
    const AVAILABLE = ['es-latam', 'es-es', 'hu'];

    // Can-do cue copy shared by both Spanish courses; only the city differs.
    const ES_CAN_DO_CUES = {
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
    };

    // Comprehensive language profiles — centralizing orthography, speech
    // locales, connectors, and exam labels so engine modules never need
    // hardcoded if-lang branches.
    const PROFILES = {
        'es-latam': {
            code: 'es-latam',
            baseCode: 'es',
            name: 'Spanish',
            courseName: 'Spanish (Latin America)',
            voices: ['es-MX', 'es-US', 'es-419', 'es-CO', 'es-AR', 'es-ES', 'es'],
            sttLocale: 'es-MX',
            contentFallback: 'es-es',
            tests: ['A1', 'A2', 'B1', 'B2', 'C1'],
            diacritics: { a: ['á'], e: ['é'], i: ['í'], o: ['ó'], u: ['ú', 'ü'], n: ['ñ'] },
            openers: { '?': '¿', '!': '¡' },
            numberWords: {
                '1': ['uno', 'una', 'un'], '2': ['dos'], '3': ['tres'], '4': ['cuatro'], '5': ['cinco'],
                '6': ['seis'], '7': ['siete'], '8': ['ocho'], '9': ['nueve'], '10': ['diez']
            },
            speechAbbreviations: { 'pa': 'para', 'pal': 'parael', 'al': 'ael', 'del': 'deel' },
            examLabels: {
                trueFalseNotStated: ['Verdadero', 'Falso', 'No se menciona en el texto']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    yo: { key: 'yo', label: 'yo' },
                    tu: { key: 'tu', label: 'tú' },
                    ud: { key: 'ud', label: 'él / ella' },
                    nosotros: { key: 'nosotros', label: 'nosotros' },
                    vosotros: { key: 'vosotros', label: 'vosotros' },
                    uds: { key: 'uds', label: 'ellos / ustedes' }
                },
                defaultPersons: ['yo', 'tu', 'ud', 'nosotros', 'uds'],
                vosotrosPersons: ['yo', 'tu', 'ud', 'nosotros', 'vosotros', 'uds'],
                tenses: [
                    { value: 'indicativo.presente',         label: 'Present' },
                    { value: 'indicativo.preterito',        label: 'Preterite' },
                    { value: 'indicativo.imperfecto',       label: 'Imperfect' },
                    { value: 'indicativo.presentePerfecto', label: 'Present Perfect' },
                    { value: 'indicativo.pluscuamperfecto', label: 'Pluperfect' },
                    { value: 'indicativo.futuro',           label: 'Future' },
                    { value: 'indicativo.condicional',      label: 'Conditional' },
                    { value: 'afirmativo',                  label: 'Imperative (Affirmative)' },
                    { value: 'negativo',                    label: 'Imperative (Negative)' },
                    { value: 'subjuntivo.presente',         label: 'Present Subjunctive' },
                    { value: 'subjuntivo.imperfecto',       label: 'Imperfect Subjunctive' },
                    { value: 'subjuntivo.presentePerfecto', label: 'Present Perfect Subjunctive' },
                    { value: 'all',                         label: 'All Tenses' }
                ]
            },
            canDoCues: Object.assign({}, ES_CAN_DO_CUES, { city: 'Mexico City' }),
            discourseConnectors: {
                A1: ['porque', 'también', 'y', 'pero', 'además', 'por ejemplo'],
                A2: ['porque', 'también', 'y', 'pero', 'además', 'por ejemplo', 'por eso', 'después', 'entonces'],
                B1: ['en primer lugar', 'por ejemplo', 'en mi opinión', 'además', 'por eso'],
                B2: ['en primer lugar', 'por ejemplo', 'en mi opinión', 'desde mi perspectiva', 'además', 'por consiguiente', 'no obstante', 'sin embargo', 'en definitiva', 'cabe destacar'],
                C1: ['no obstante', 'sin embargo', 'por consiguiente', 'en definitiva', 'cabe destacar', 'a pesar de que', 'si bien', 'en lo que respecta a', 'asimismo', 'en última instancia']
            }
        },
        'es-es': {
            code: 'es-es',
            baseCode: 'es',
            name: 'Spanish',
            courseName: 'Spanish (Spain)',
            voices: ['es-ES', 'es'],
            sttLocale: 'es-ES',
            contentFallback: 'es-latam',
            tests: ['A1', 'A2', 'B1', 'B2', 'C1'],
            diacritics: { a: ['á'], e: ['é'], i: ['í'], o: ['ó'], u: ['ú', 'ü'], n: ['ñ'] },
            openers: { '?': '¿', '!': '¡' },
            numberWords: {
                '1': ['uno', 'una', 'un'], '2': ['dos'], '3': ['tres'], '4': ['cuatro'], '5': ['cinco'],
                '6': ['seis'], '7': ['siete'], '8': ['ocho'], '9': ['nueve'], '10': ['diez']
            },
            speechAbbreviations: { 'pa': 'para', 'pal': 'parael', 'al': 'ael', 'del': 'deel' },
            paradigm: {
                hasVosotros: true,
                persons: {
                    yo: { key: 'yo', label: 'yo' },
                    tu: { key: 'tu', label: 'tú' },
                    ud: { key: 'ud', label: 'él / ella' },
                    nosotros: { key: 'nosotros', label: 'nosotros' },
                    vosotros: { key: 'vosotros', label: 'vosotros' },
                    uds: { key: 'uds', label: 'ellos / ustedes' }
                },
                defaultPersons: ['yo', 'tu', 'ud', 'nosotros', 'vosotros', 'uds'],
                vosotrosPersons: ['yo', 'tu', 'ud', 'nosotros', 'vosotros', 'uds'],
                tenses: [
                    { value: 'indicativo.presente',         label: 'Present' },
                    { value: 'indicativo.preterito',        label: 'Preterite' },
                    { value: 'indicativo.imperfecto',       label: 'Imperfect' },
                    { value: 'indicativo.presentePerfecto', label: 'Present Perfect' },
                    { value: 'indicativo.pluscuamperfecto', label: 'Pluperfect' },
                    { value: 'indicativo.futuro',           label: 'Future' },
                    { value: 'indicativo.condicional',      label: 'Conditional' },
                    { value: 'afirmativo',                  label: 'Imperative (Affirmative)' },
                    { value: 'negativo',                    label: 'Imperative (Negative)' },
                    { value: 'subjuntivo.presente',         label: 'Present Subjunctive' },
                    { value: 'subjuntivo.imperfecto',       label: 'Imperfect Subjunctive' },
                    { value: 'subjuntivo.presentePerfecto', label: 'Present Perfect Subjunctive' },
                    { value: 'all',                         label: 'All Tenses' }
                ]
            },
            canDoCues: Object.assign({}, ES_CAN_DO_CUES, { city: 'Madrid' }),
            examLabels: {
                trueFalseNotStated: ['Verdadero', 'Falso', 'No se menciona en el texto']
            },
            discourseConnectors: {
                A1: ['porque', 'también', 'y', 'pero', 'además', 'por ejemplo'],
                A2: ['porque', 'también', 'y', 'pero', 'además', 'por ejemplo', 'por eso', 'después', 'entonces'],
                B1: ['en primer lugar', 'por ejemplo', 'en mi opinión', 'además', 'por eso'],
                B2: ['en primer lugar', 'por ejemplo', 'en mi opinión', 'desde mi perspectiva', 'además', 'por consiguiente', 'no obstante', 'sin embargo', 'en definitiva', 'cabe destacar'],
                C1: ['no obstante', 'sin embargo', 'por consiguiente', 'en definitiva', 'cabe destacar', 'a pesar de que', 'si bien', 'en lo que respecta a', 'asimismo', 'en última instancia']
            }
        },
        hu: {
            code: 'hu',
            baseCode: 'hu',
            name: 'Hungarian',
            courseName: 'Hungarian',
            voices: ['hu-HU', 'hu'],
            sttLocale: 'hu-HU',
            tests: ['A1', 'A2', 'B1', 'B2', 'C1'],
            diacritics: { a: ['á'], e: ['é'], i: ['í'], o: ['ó', 'ö', 'ő'], u: ['ú', 'ü', 'ű'] },
            openers: {},
            numberWords: {
                '1': ['egy'], '2': ['ketto', 'ket'], '3': ['harom'], '4': ['negy'], '5': ['ot'],
                '6': ['hat'], '7': ['het'], '8': ['nyolc'], '9': ['kilenc'], '10': ['tiz']
            },
            speechAbbreviations: { 'db': 'darab' },
            examLabels: {
                trueFalseNotStated: ['Igaz', 'Hamis', 'A szöveg nem tartalmaz ilyen információt']
            },
            canDoCues: {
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
            discourseConnectors: {
                A1: ['és', 'mert', 'is', 'de', 'szintén', 'szerintem'],
                A2: ['és', 'mert', 'is', 'de', 'szintén', 'szerintem', 'ezért', 'például', 'aztán'],
                B1: ['véleményem szerint', 'szerintem', 'úgy gondolom', 'először is', 'például', 'ugyanakkor', 'azonban', 'ezért', 'másrészt', 'egyrészt'],
                B2: ['véleményem szerint', 'úgy vélem', 'meglátásom szerint', 'elsőként', 'például', 'ugyanakkor', 'mindazonáltal', 'ennek következtében', 'másrészt', 'egyrészt', 'összességében'],
                C1: ['mindazonáltal', 'ennek következtében', 'ugyanakkor', 'összességében', 'meglátásom szerint', 'következésképpen', 'mindemellett', 'ezzel szemben', 'tekintettel arra', 'végső soron']
            },
            informalTextingNote: "When Hungarian people text, accents are often left out — these exchanges simulate that, so don't be surprised if they're missing."
        },
        fr: {
            code: 'fr',
            baseCode: 'fr',
            name: 'French',
            courseName: 'French',
            voices: ['fr-FR', 'fr-CA', 'fr'],
            sttLocale: 'fr-FR',
            tests: [],
            diacritics: {
                e: ['é', 'è', 'ê', 'ë'],
                a: ['à', 'â'],
                i: ['î', 'ï'],
                o: ['ô'],
                u: ['ù', 'û', 'ü'],
                c: ['ç'],
                y: ['ÿ'],
                oe: ['œ'],
                ae: ['æ']
            },
            openers: {},
            numberWords: {
                '1': ['un', 'une'], '2': ['deux'], '3': ['trois'], '4': ['quatre'], '5': ['cinq'],
                '6': ['six'], '7': ['sept'], '8': ['huit'], '9': ['neuf'], '10': ['dix']
            },
            speechAbbreviations: {
                "j'ai": 'jai', "c'est": 'cest', "d'accord": 'daccord', "l'un": 'lun',
                "qu'il": 'quil', "n'est": 'nest', "s'il": 'sil', "m'a": 'ma', "t'en": 'ten'
            },
            examLabels: {
                trueFalseNotStated: ['Vrai', 'Faux', 'Non mentionné dans le texte']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    je: { key: 'je', label: "je / j'" },
                    tu: { key: 'tu', label: 'tu' },
                    il: { key: 'il', label: 'il / elle / on' },
                    nous: { key: 'nous', label: 'nous' },
                    vous: { key: 'vous', label: 'vous' },
                    ils: { key: 'ils', label: 'ils / elles' }
                },
                defaultPersons: ['je', 'tu', 'il', 'nous', 'vous', 'ils'],
                tenses: [
                    { value: 'indicatif.present',             label: 'Présent' },
                    { value: 'indicatif.passe_compose',       label: 'Passé composé' },
                    { value: 'indicatif.imparfait',           label: 'Imparfait' },
                    { value: 'indicatif.futur_simple',        label: 'Futur simple' },
                    { value: 'indicatif.conditionnel_present', label: 'Conditionnel présent' },
                    { value: 'subjonctif.present',            label: 'Subjonctif présent' },
                    { value: 'indicatif.plus_que_parfait',    label: 'Plus-que-parfait' },
                    { value: 'all',                           label: 'All Tenses' }
                ]
            },
            canDoCues: {
                city: 'Paris',
                monthsExamples: 'janvier, février, mars...',
                monthInEvent: 'State when an event or your birthday is using "en" (e.g. "En octobre..." or "En décembre...")',
                daysExamples: 'lundi, mardi...',
                dayInEvent: 'Say which day you do an activity (e.g. le lundi, le vendredi)',
                cafeGreeting: 'Polite greeting (Bonjour / Bonsoir)',
                cafeOrder: 'Order a drink or snack (e.g. "Un café s\'il vous plaît")',
                cafeBill: 'Conclude politely or ask for the bill ("L\'addition, s\'il vous plaît" / "Merci beaucoup")',
                restaurantGreeting: 'Greeting and request a table ("Une table pour deux, s\'il vous plaît")',
                restaurantOrder: 'Order food and drinks ("En entrée je voudrais... et comme plat...")',
                restaurantBill: 'Ask for the bill ("L\'addition, s\'il vous plaît")',
                directionsInterruption: 'Polite opening (Excusez-moi / Pardon)',
                directionsAsk: 'Ask for directions (e.g. "Où est la gare ?")',
                directionsThanks: 'Thank the person (Merci beaucoup)'
            },
            discourseConnectors: {
                A1: ['et', 'mais', 'parce que', 'aussi', 'alors', 'par exemple'],
                A2: ['donc', "d'abord", 'puis', 'ensuite', 'après', 'pourtant', 'en plus', 'par exemple'],
                B1: ['en fait', 'cependant', 'en revanche', 'par conséquent', 'à mon avis', 'tandis que'],
                B2: ['néanmoins', 'toutefois', "d'ailleurs", 'en outre', 'ainsi', 'nonobstant']
            }
        },
        it: {
            code: 'it',
            baseCode: 'it',
            name: 'Italian',
            courseName: 'Italian',
            voices: ['it-IT', 'it'],
            sttLocale: 'it-IT',
            tests: [],
            diacritics: {
                a: ['à'],
                e: ['è', 'é'],
                i: ['ì', 'í'],
                o: ['ò', 'ó'],
                u: ['ù', 'ú']
            },
            openers: {},
            numberWords: {
                '1': ['uno', 'una', 'un'], '2': ['due'], '3': ['tre'], '4': ['quattro'], '5': ['cinque'],
                '6': ['sei'], '7': ['sette'], '8': ['otto'], '9': ['nove'], '10': ['dieci']
            },
            speechAbbreviations: {
                "d'accordo": 'daccordo', "c'è": 'ce', "c'era": 'cera', "l'ho": 'lho',
                "all'": 'all', "dell'": 'dell', "nell'": 'nell', "sull'": 'sull', "dall'": 'dall'
            },
            examLabels: {
                trueFalseNotStated: ['Vero', 'Falso', 'Non indicato nel testo']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    io: { key: 'io', label: 'io' },
                    tu: { key: 'tu', label: 'tu' },
                    lui: { key: 'lui', label: 'lui / lei / Lei' },
                    noi: { key: 'noi', label: 'noi' },
                    voi: { key: 'voi', label: 'voi' },
                    loro: { key: 'loro', label: 'loro' }
                },
                defaultPersons: ['io', 'tu', 'lui', 'noi', 'voi', 'loro'],
                tenses: [
                    { value: 'indicativo.presente',             label: 'Presente' },
                    { value: 'indicativo.passato_prossimo',       label: 'Passato prossimo' },
                    { value: 'indicativo.imperfetto',           label: 'Imperfetto' },
                    { value: 'indicativo.futuro_semplice',        label: 'Futuro semplice' },
                    { value: 'indicativo.condizionale_presente', label: 'Condizionale presente' },
                    { value: 'congiuntivo.presente',            label: 'Congiuntivo presente' },
                    { value: 'congiuntivo.imperfetto',          label: 'Congiuntivo imperfetto' },
                    { value: 'indicativo.passato_remoto',        label: 'Passato remoto' },
                    { value: 'all',                           label: 'All Tenses' }
                ]
            },
            canDoCues: {
                city: 'Rome',
                monthsExamples: 'gennaio, febbraio, marzo...',
                monthInEvent: 'State when an event or your birthday is using "a" or "in" (e.g. "A ottobre..." or "In dicembre...")',
                daysExamples: 'lunedì, martedì...',
                dayInEvent: 'Say which day you do an activity (e.g. il lunedì, il venerdì)',
                cafeGreeting: 'Polite greeting (Buongiorno / Ciao)',
                cafeOrder: 'Order a drink or snack (e.g. "Un caffè e un cornetto, per favore")',
                cafeBill: 'Conclude politely or ask for the bill ("Il conto, per favore" / "Grazie mille")',
                restaurantGreeting: 'Greeting and request a table ("Un tavolo per due, per favore")',
                restaurantOrder: 'Order food and drinks ("Come primo prendo... e di secondo...")',
                restaurantBill: 'Ask for the bill ("Il conto, per favore")',
                directionsInterruption: 'Polite opening (Scusi / Scusa)',
                directionsAsk: 'Ask for directions (e.g. "Dov\'è la stazione ferroviaria?")',
                directionsThanks: 'Thank the person (Grazie mille)'
            },
            discourseConnectors: {
                A1: ['e', 'ma', 'perché', 'anche', 'allora', 'per esempio'],
                A2: ['quindi', 'prima', 'poi', 'dopo', 'tuttavia', 'inoltre', 'per esempio'],
                B1: ['in realtà', 'tuttavia', 'd\'altronde', 'di conseguenza', 'secondo me', 'mentre'],
                B2: ['nondimeno', 'ciononostante', 'd\'altra parte', 'inoltre', 'pertanto', 'benché']
            }
        },
        pl: {
            code: 'pl',
            baseCode: 'pl',
            name: 'Polish',
            courseName: 'Polish',
            voices: ['pl-PL', 'pl'],
            sttLocale: 'pl-PL',
            tests: [],
            diacritics: {
                a: ['ą'],
                c: ['ć'],
                e: ['ę'],
                l: ['ł'],
                n: ['ń'],
                o: ['ó'],
                s: ['ś'],
                z: ['ź', 'ż']
            },
            openers: {},
            numberWords: {
                '1': ['jeden', 'jedna', 'jedno', 'jednej', 'jednego'],
                '2': ['dwa', 'dwie', 'dwóch', 'dwaj', 'dwoje'],
                '3': ['trzy', 'trzech', 'trzej'],
                '4': ['cztery', 'czterech', 'czterej'],
                '5': ['pięć', 'pięciu'],
                '6': ['sześć', 'sześciu'],
                '7': ['siedem', 'siedmiu'],
                '8': ['osiem', 'ośmiu'],
                '9': ['dziewięć', 'dziewięciu'],
                '10': ['dziesięć', 'dziesięciu']
            },
            speechAbbreviations: {
                'np.': 'na przykład',
                'm.in.': 'między innymi',
                'tzn.': 'to znaczy',
                'itd.': 'i tak dalej',
                'itp.': 'i tym podobne'
            },
            examLabels: {
                trueFalseNotStated: ['Prawda', 'Fałsz', 'Brak informacji']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    ja: { key: 'ja', label: 'ja' },
                    ty: { key: 'ty', label: 'ty' },
                    on: { key: 'on', label: 'on / ona / ono' },
                    my: { key: 'my', label: 'my' },
                    wy: { key: 'wy', label: 'wy' },
                    oni: { key: 'oni', label: 'oni / one' }
                },
                defaultPersons: ['ja', 'ty', 'on', 'my', 'wy', 'oni'],
                tenses: [
                    { value: 'indicativo.presente', label: 'Czas teraźniejszy (Present)' },
                    { value: 'indicativo.przeszly', label: 'Czas przeszły (Past)' },
                    { value: 'indicativo.przyszly', label: 'Czas przyszły (Future)' },
                    { value: 'tryb.przypuszczajacy', label: 'Tryb przypuszczający (Conditional)' },
                    { value: 'tryb.rozkazujacy', label: 'Tryb rozkazujący (Imperative)' },
                    { value: 'all', label: 'All Tenses' }
                ]
            },
            canDoCues: {
                city: 'Warsaw',
                monthsExamples: 'styczeń, luty, marzec...',
                monthInEvent: 'State when an event or your birthday is using "w" (e.g. "W październiku..." or "W grudniu...")',
                daysExamples: 'poniedziałek, wtorek...',
                dayInEvent: 'Say which day you do an activity (e.g. w poniedziałek, w piątek)',
                cafeGreeting: 'Polite greeting (Dzień dobry / Cześć)',
                cafeOrder: 'Order a drink or snack (e.g. "Poproszę kawę z mlekiem i sernik")',
                cafeBill: 'Conclude politely or ask for the bill ("Poproszę rachunek" / "Dziękuję bardzo")',
                restaurantGreeting: 'Greeting and request a table ("Stolik dla dwóch osób, poproszę")',
                restaurantOrder: 'Order food and drinks ("Na pierwsze danie wezmę... a na drugie...")',
                restaurantBill: 'Ask for the bill ("Rachunek, poproszę")',
                directionsInterruption: 'Polite opening (Przepraszam)',
                directionsAsk: 'Ask for directions (e.g. "Gdzie jest dworzec kolejowy?")',
                directionsThanks: 'Thank the person (Dziękuję bardzo)'
            },
            discourseConnectors: {
                A1: ['i', 'ale', 'ponieważ', 'też', 'na przykład', 'więc'],
                A2: ['dlatego', 'najpierw', 'potem', 'później', 'jednak', 'oprócz tego', 'na przykład'],
                B1: ['w rzeczywistości', 'mimo to', 'z kolei', 'w konsekwencji', 'moim zdaniem', 'podczas gdy'],
                B2: ['niemniej jednak', 'pomimo tego', 'z drugiej strony', 'ponadto', 'w związku z tym', 'chociaż']
            }
        },
        cs: {
            code: 'cs',
            baseCode: 'cs',
            name: 'Czech',
            courseName: 'Czech',
            voices: ['cs-CZ', 'cs'],
            sttLocale: 'cs-CZ',
            tests: [],
            diacritics: {
                a: ['á'],
                c: ['č'],
                d: ['ď'],
                e: ['é', 'ě'],
                i: ['í'],
                n: ['ň'],
                o: ['ó'],
                r: ['ř'],
                s: ['š'],
                t: ['ť'],
                u: ['ú', 'ů'],
                y: ['ý'],
                z: ['ž']
            },
            openers: {},
            numberWords: {
                '1': ['jeden', 'jedna', 'jedno', 'jednoho', 'jedné', 'jednomu'],
                '2': ['dva', 'dvě', 'dvou', 'dvěma'],
                '3': ['tři', 'tří', 'třem', 'třemi'],
                '4': ['čtyři', 'čtyř', 'čtyřem', 'čtyřmi'],
                '5': ['pět', 'pěti'],
                '6': ['šest', 'šesti'],
                '7': ['sedm', 'sedmi'],
                '8': ['osm', 'osmi'],
                '9': ['devět', 'devíti'],
                '10': ['deset', 'deseti']
            },
            speechAbbreviations: {
                'např.': 'na příklad',
                'atd.': 'a tak dále',
                'tj.': 'to jest',
                'tzv.': 'tak zvaný',
                'tzn.': 'to znamená'
            },
            examLabels: {
                trueFalseNotStated: ['Ano', 'Ne', 'Neuvedeno']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    ja: { key: 'ja', label: 'já' },
                    ty: { key: 'ty', label: 'ty' },
                    on: { key: 'on', label: 'on / ona / ono' },
                    my: { key: 'my', label: 'my' },
                    vy: { key: 'vy', label: 'vy' },
                    oni: { key: 'oni', label: 'oni / ony / ona' }
                },
                defaultPersons: ['ja', 'ty', 'on', 'my', 'vy', 'oni'],
                tenses: [
                    { value: 'indicativo.presente', label: 'Přítomný čas (Present)' },
                    { value: 'indicativo.minuly', label: 'Minulý čas (Past)' },
                    { value: 'indicativo.budouci', label: 'Budoucí čas (Future)' },
                    { value: 'podminovaci', label: 'Podmiňovací způsob (Conditional)' },
                    { value: 'rozkazovaci', label: 'Rozkazovací způsob (Imperative)' },
                    { value: 'all', label: 'All Tenses' }
                ]
            },
            canDoCues: {
                city: 'Prague',
                monthsExamples: 'leden, únor, březen...',
                monthInEvent: 'State when an event or your birthday is using "v" (e.g. "V říjnu..." or "V prosinci...")',
                daysExamples: 'pondělí, úterý...',
                dayInEvent: 'Say which day you do an activity (e.g. v pondělí, v pátek)',
                cafeGreeting: 'Polite greeting (Dobrý den / Ahoj)',
                cafeOrder: 'Order a drink or snack (e.g. "Dám si kávu s mlékem a jablečný závin")',
                cafeBill: 'Conclude politely or ask for the bill ("Zaplatím" / "Účet, prosím")',
                restaurantGreeting: 'Greeting and request a table ("Stůl pro dva, prosím")',
                restaurantOrder: 'Order food and drinks ("Jako předkrm si dám... a jako hlavní jídlo...")',
                restaurantBill: 'Ask for the bill ("Zaplatíme, prosím")',
                directionsInterruption: 'Polite opening (Promiňte / S dovolením)',
                directionsAsk: 'Ask for directions (e.g. "Kde je vlakové nádraží?")',
                directionsThanks: 'Thank the person (Děkuji moc)'
            },
            discourseConnectors: {
                A1: ['a', 'ale', 'protože', 'taky', 'například', 'takže'],
                A2: ['proto', 'nejdřív', 'potom', 'později', 'však', 'kromě toho', 'například'],
                B1: ['ve skutečnosti', 'přesto', 'naopak', 'v důsledku toho', 'podle mě', 'zatímco'],
                B2: ['nicméně', 'navzdory tomu', 'na druhou stranu', 'navíc', 'v souvislosti s tím', 'ačkoli']
            }
        },
        sk: {
            code: 'sk',
            baseCode: 'sk',
            name: 'Slovak',
            courseName: 'Slovak',
            voices: ['sk-SK', 'sk'],
            sttLocale: 'sk-SK',
            tests: [],
            diacritics: {
                a: ['á', 'ä'],
                c: ['č'],
                d: ['ď'],
                e: ['é'],
                i: ['í'],
                l: ['ĺ', 'ľ'],
                n: ['ň'],
                o: ['ó', 'ô'],
                r: ['ŕ'],
                s: ['š'],
                t: ['ť'],
                u: ['ú'],
                y: ['ý'],
                z: ['ž']
            },
            openers: {},
            numberWords: {
                '1': ['jeden', 'jedna', 'jedno', 'jedného', 'jednej', 'jednému'],
                '2': ['dva', 'dve', 'dvoch', 'dvom', 'dvoma'],
                '3': ['tri', 'troch', 'trom', 'tromi'],
                '4': ['štyri', 'štyroch', 'štyrom', 'štyrmi'],
                '5': ['päť', 'piatich', 'piatim', 'piatimi'],
                '6': ['šesť', 'šiestich', 'šiestim', 'šiestimi'],
                '7': ['sedem', 'siedmich', 'siedmim', 'siedmimi'],
                '8': ['osem', 'ôsmich', 'ôsmim', 'ôsmimi'],
                '9': ['deväť', 'deviatich', 'deviatim', 'deviatimi'],
                '10': ['desať', 'desiatich', 'desiatim', 'desiatimi']
            },
            speechAbbreviations: {
                'napr.': 'na príklad',
                'atď.': 'a tak ďalej',
                't.j.': 'to jest',
                'tzv.': 'tak zvaný',
                'tzn.': 'to znamená'
            },
            examLabels: {
                trueFalseNotStated: ['Áno', 'Nie', 'Neuvedené']
            },
            paradigm: {
                hasVosotros: false,
                persons: {
                    ja: { key: 'ja', label: 'ja' },
                    ty: { key: 'ty', label: 'ty' },
                    on: { key: 'on', label: 'on / ona / ono' },
                    my: { key: 'my', label: 'my' },
                    vy: { key: 'vy', label: 'vy' },
                    oni: { key: 'oni', label: 'oni / ony' }
                },
                defaultPersons: ['ja', 'ty', 'on', 'my', 'vy', 'oni'],
                tenses: [
                    { value: 'indicativo.presente', label: 'Prítomný čas (Present)' },
                    { value: 'indicativo.minuly', label: 'Minulý čas (Past)' },
                    { value: 'indicativo.budouci', label: 'Budúci čas (Future)' },
                    { value: 'podminovaci', label: 'Podmieňovací spôsob (Conditional)' },
                    { value: 'rozkazovaci', label: 'Rozkazovací spôsob (Imperative)' },
                    { value: 'all', label: 'All Tenses' }
                ]
            },
            canDoCues: {
                city: 'Bratislava',
                monthsExamples: 'január, február, marec...',
                monthInEvent: 'State when an event or your birthday is using "v" (e.g. "V októbri..." or "V decembri...")',
                daysExamples: 'pondelok, utorok...',
                dayInEvent: 'Say which day you do an activity (e.g. v pondelok, v piatok)',
                cafeGreeting: 'Polite greeting (Dobrý deň / Ahoj)',
                cafeOrder: 'Order a drink or snack (e.g. "Dám si kávu s mliekom a jablkový koláč")',
                cafeBill: 'Conclude politely or ask for the bill ("Zaplatím" / "Účet, prosím")',
                restaurantGreeting: 'Greeting and request a table ("Stôl pre dvoch, prosím")',
                restaurantOrder: 'Order food and drinks ("Ako predjedlo si dám... a ako hlavné jedlo...")',
                restaurantBill: 'Ask for the bill ("Zaplatíme, prosím")',
                directionsInterruption: 'Polite opening (Prepáčte / S dovolením)',
                directionsAsk: 'Ask for directions (e.g. "Kde je železničná stanica?")',
                directionsThanks: 'Thank the person (Ďakujem veľmi pekne)'
            },
            discourseConnectors: {
                A1: ['a', 'ale', 'pretože', 'tiež', 'napríklad', 'takže'],
                A2: ['preto', 'najprv', 'potom', 'neskôr', 'však', 'okrem toho', 'napríklad'],
                B1: ['v skutočnosti', 'napriek tomu', 'naopak', 'v dôsledku toho', 'podľa mňa', 'kým'],
                B2: ['napriek tomu', 'na druhej strane', 'navyše', 'v súvislosti s tým', 'hoci']
            }
        }
    };

    let current = DEFAULT;
    try {
        const stored = localStorage.getItem(SETTING_KEY);
        current = (stored === 'es') ? 'es-latam' : (stored || DEFAULT);
    } catch (error) {
        // Private browsing with storage disabled: the default is fine.
    }

    function code() {
        return current;
    }

    // BCP 47 tag for marking target-language text with a lang attribute
    // (WCAG 3.1.2), so screen readers switch voice. Course codes aren't valid
    // tags themselves: es-latam is Latin American Spanish, es-419.
    const HTML_LANG = { 'es-es': 'es-ES', 'es-latam': 'es-419', hu: 'hu' };
    function htmlLang(targetCode) {
        const c = targetCode || current;
        return HTML_LANG[c] || String(c).split('-')[0];
    }

    function defaultCode() {
        return DEFAULT;
    }

    function paradigm(targetCode) {
        const p = profile(targetCode);
        return (p && p.paradigm) ? p.paradigm : null;
    }

    function profile(targetCode) {
        const c = targetCode || current;
        if (PROFILES[c]) return PROFILES[c];
        const base = c.split('-')[0];
        if (PROFILES[base]) return PROFILES[base];
        return {
            code: c,
            baseCode: base,
            name: LANGUAGE_NAMES[c] || c,
            courseName: COURSE_NAMES[c] || c,
            voices: VOICES[c] || [c],
            sttLocale: c,
            tests: ['A1', 'A2'],
            diacritics: {},
            openers: {},
            examLabels: { trueFalseNotStated: ['True', 'False', 'Not Stated'] },
            discourseConnectors: { A1: [], A2: [], B1: [], B2: [] }
        };
    }

    function registerProfile(cfg) {
        if (!cfg || !cfg.code) return;
        PROFILES[cfg.code] = Object.assign({}, profile(cfg.code), cfg);
        if (cfg.voices) VOICES[cfg.code] = cfg.voices;
        if (cfg.name) LANGUAGE_NAMES[cfg.code] = cfg.name;
        if (cfg.courseName) COURSE_NAMES[cfg.code] = cfg.courseName;
        if (cfg.isAvailable && !AVAILABLE.includes(cfg.code)) AVAILABLE.push(cfg.code);
    }

    function sttLocale(targetCode) {
        return profile(targetCode).sttLocale || (targetCode || current);
    }

    // Digit -> spoken number words, for matching "dos" against "2" in speech.
    function numberWords(targetCode) {
        return profile(targetCode).numberWords || {};
    }

    // Spoken contractions the recogniser may return ('pa' for 'para').
    function speechAbbreviations(targetCode) {
        return profile(targetCode).speechAbbreviations || {};
    }

    // A sibling course whose content can stand in for a missing file
    // (es-latam borrows es-es). null when the course has none.
    function contentFallback(targetCode) {
        return profile(targetCode).contentFallback || null;
    }

    function diacritics(targetCode) {
        return profile(targetCode).diacritics || {};
    }

    function openers(targetCode) {
        return profile(targetCode).openers || {};
    }

    function examLabels(targetCode) {
        return profile(targetCode).examLabels || {};
    }

    function discourseConnectors(level, targetCode) {
        const p = profile(targetCode);
        const lvl = (level || 'B1').toUpperCase();
        return (p.discourseConnectors && (p.discourseConnectors[lvl] || p.discourseConnectors.B2)) || [];
    }

    function canDoCues(targetCode) {
        const p = profile(targetCode);
        return p.canDoCues || profile('es-latam').canDoCues || {};
    }

    // Natural language name for exercises and prompts ('Spanish', 'Hungarian')
    function name() {
        return LANGUAGE_NAMES[current] || current;
    }

    function languageNameFor(otherCode) {
        return LANGUAGE_NAMES[otherCode] || COURSE_NAMES[otherCode] || otherCode;
    }

    // The display name for any course code, not just the current one —
    // for rendering a picker over all of them.
    function nameFor(otherCode) {
        return COURSE_NAMES[otherCode] || otherCode;
    }

    function courseName() {
        return COURSE_NAMES[current] || current;
    }

    function available() {
        return AVAILABLE.slice();
    }

    function voices(code) {
        return VOICES[code || current] || [code || current];
    }

    // A path inside the current course: content('lessons/a1/a1-01.json').
    function content(path) {
        return `content/${current}/${path}`;
    }

    // A localStorage key scoped to the current course. Spanish lesson 3 and
    // Hungarian lesson 3 share an id, so without this, finishing one would
    // mark the other complete and both decks would pour into one pile.
    function key(name) {
        return `${current}:${name}`;
    }

    // Universal target text accessor that accepts any exercise/pair/card item shape
    function targetText(item) {
        if (!item) return '';
        if (typeof item === 'string') return item;
        const base = current.split('-')[0];
        return item.target || item.lemma || item[current] || item[base] || item.hungarian || item.spanish || item.sentence || '';
    }

    // Universal lemma accessor that accepts any dictionary/word/card item shape
    function targetLemma(item) {
        if (!item) return '';
        if (typeof item === 'string') return item;
        const base = current.split('-')[0];
        return item.target || item.lemma || item[current] || item[base] || item.hungarian || item.spanish || item.word || '';
    }

    // Migrate older keys to course-scoped names without losing learner progress.
    function migrateLegacyKeys() {
        try {
            if (localStorage.getItem('app_legacyKeysMigrated') === '1') {
                if (localStorage.getItem(SETTING_KEY) === 'es') {
                    localStorage.setItem(SETTING_KEY, 'es-latam');
                }
                return;
            }
            // 1. Unscoped legacy keys -> es:
            const legacy = {
                'spanishApp_srsDeck': 'es:srsDeck',
                'spanishMastery_progress': 'es:progress',
                'spanishApp_readStories': 'es:readStories'
            };
            for (const [from, to] of Object.entries(legacy)) {
                const value = localStorage.getItem(from);
                if (value !== null && localStorage.getItem(to) === null) {
                    localStorage.setItem(to, value);
                }
            }

            // 2. es: -> es-latam:
            const esToLatam = {
                'es:srsDeck': 'es-latam:srsDeck',
                'es:progress': 'es-latam:progress',
                'es:readStories': 'es-latam:readStories'
            };
            for (const [from, to] of Object.entries(esToLatam)) {
                if (to === 'es-latam:srsDeck' && localStorage.getItem('es-latam:srsResetLog') !== null) {
                    continue;
                }
                const value = localStorage.getItem(from);
                if (value !== null && localStorage.getItem(to) === null) {
                    localStorage.setItem(to, value);
                }
            }

            // 3. Stored language setting migration
            if (localStorage.getItem(SETTING_KEY) === 'es') {
                localStorage.setItem(SETTING_KEY, 'es-latam');
            }
            localStorage.setItem('app_legacyKeysMigrated', '1');
        } catch (error) {
            console.warn('Language: could not migrate saved data', error);
        }
    }

    function set(next) {
        if (!next || next === current) return;
        current = next;
        try {
            localStorage.setItem(SETTING_KEY, next);
            if (localStorage.getItem('parlour_first_open_completed') === 'true') {
                localStorage.setItem(`${next}:diagnosticOnboardingDismissed`, 'true');
            }
        } catch (error) {
            console.warn('Language: could not save the chosen course', error);
        }
        document.dispatchEvent(new CustomEvent('language-changed', { detail: next }));
    }

    migrateLegacyKeys();

    const TARGET_SELECTOR = '.lsn-es, .sp-es-text, .sp-es-lead, .sp-recap-es, .dk-word-es, ' +
        '.dk-picker-result-es, .lt-vocab-es, .hce-fact-hu, .word, ' +
        // ECL / DELE exam hub: its whole interface is in the target language.
        '.cefr-exam-hub, ' +
        // Grammar driller: the gapped sentence, the sentence to correct, the
        // learner's answer box and the sentence being built.
        '.gd-broken-sentence, .gd-input, .gd-build-target, ' +
        // Cultural and CCSE exam hubs: the target-language row names (their
        // English gloss is .hce-row-en).
        '.hce-row-name, ' +
        // Level tests: gapped sentences, gap inputs, reading passages and
        // listening transcripts.
        '.lt-sentence, .lt-input, .lt-gap-context, .lt-passage, .lt-turn-text';
    // Text that may be either language (driller options and tiles, exam
    // answer keys): marked only when guessLanguage() is sure.
    const GUESS_SELECTOR = '.gd-option, .gd-tile, .gd-missed-correct, .gd-missed-answers, ' +
        '.lt-opt-btn, .lt-choice-prompt, .lt-select, .cefr-opt-text, .grammar-opt-btn, .drill-opt-btn, .dkl-option, ' +
        // Workshop cards (writing and listening tasks are titled in the
        // target language, other cards in English) and verb-table pronouns.
        '.wk-card-title, .wk-card-sub, .wk-pill, .vtable-label';
    // English text that quotes target-language words or answers ("Which
    // means «ház»?", 'The answer was "házban"'): quoted spans get their own
    // lang when guessLanguage() says they are target-language.
    const QUOTE_SELECTOR = '.lsn-question, .lsn-feedback, .lsn-explanation, .gd-question, ' +
        '.gd-feedback, .gd-explanation, .lt-q-text, .lt-question';
    const ENGLISH_HINT_SELECTOR = '.gd-blank-hint, .hce-row-en, .lsn-key-hint';

    const EN_WORDS = new Set(('the of and to you it its it\'s with for this that was are were i i\'m ' +
        'don\'t doesn\'t he she they we my your his her our their have has had will would what which ' +
        'how why when where who word words means mean answer sentence because not can could do does ' +
        'did at an by from or but if than then there here been being am').split(' '));
    const TARGET_WORDS = {
        hu: 'az és nem van egy hogy meg de ez mi ki vagy nincs már még csak itt ott vagyok vagy volt lesz ' +
            'én te ő mi ti ők sem mert ha akkor mit hol hova honnan mikor miért nagyon',
        es: 'el la los las de del que y en un una es son está están por con para se lo le mi yo tú tu su ' +
            'al muy pero qué cómo dónde cuándo porque también hay',
        fr: 'le la les des du une est sont et je tu il elle nous vous ils avec pour dans que qui pas',
        it: 'il lo la gli le di del della che è sono e un una per con non anche',
        pl: 'nie jest są się na w z że to do co jak ale czy',
        cs: 'je jsou se na v z že to do co jak ale není',
        sk: 'je sú sa na v z že to do čo ako ale nie'
    };
    // Words that are function words in both English and the course
    // language ("he comido", "has visto"): evidence for neither side.
    const NEUTRAL_WORDS = { es: ['he', 'has', 'me', 'no'], fr: ['on', 'a'], it: ['a', 'come'] };
    const _targetWordSets = {};
    function _targetWords(base) {
        if (!_targetWordSets[base]) _targetWordSets[base] = new Set((TARGET_WORDS[base] || '').split(' ').filter(Boolean));
        return _targetWordSets[base];
    }

    // 'target', 'en' or '' (unsure). Target-language evidence: letters with
    // diacritics, ¿ ¡ « », and common function words of the course
    // language; English evidence: common English function words. Only one
    // side may have evidence: mixed or no evidence returns ''. A
    // single bare word ("casa", "dog") is left unsure on purpose: a wrong
    // lang is worse than none.
    function guessLanguage(text, targetCode) {
        const t = String(text || '').trim().toLowerCase();
        if (!t) return '';
        const base = String(targetCode || current).split('-')[0];
        const tw = _targetWords(base);
        const words = t.match(/[a-zÀ-ɏ']+/g) || [];
        let target = /[À-ɏ¿¡]/.test(t) ? 1 : 0;
        let en = 0;
        const neutral = NEUTRAL_WORDS[base] || [];
        for (const w of words) {
            if (neutral.includes(w)) continue;
            if (tw.has(w)) target++;
            else if (EN_WORDS.has(w)) en++;
        }
        if (target && !en) return 'target';
        if (en && !target) return 'en';
        return '';
    }

    // Quoted spans: «…», “…”, ‘…’, "…", and '…' when the quote marks sit
    // at word edges (so "Bartleby's" is not a quote). No lookbehind: older
    // Safari can't parse it, and a syntax error here would stop the app.
    const QUOTE_RE = /«([^»]+)»|“([^”]+)”|‘([^’]+)’|"([^"]+)"|(^|[\s(:[])'([^']+)'(?=[\s.,;:!?)\]]|$)/g;
    function _quoteSegments(text) {
        const segs = [];
        QUOTE_RE.lastIndex = 0;
        let m;
        while ((m = QUOTE_RE.exec(text))) {
            const inner = m[1] || m[2] || m[3] || m[4] || m[6];
            if (!inner) continue;
            const lead = m[6] ? (m[5] || '').length + 1 : 1;
            const start = m.index + lead;
            segs.push({ start, end: start + inner.length, inner });
        }
        return segs;
    }
    function _stripQuotes(text) {
        let out = ''; let last = 0;
        for (const sg of _quoteSegments(text)) { out += text.slice(last, sg.start); last = sg.end; }
        return out + text.slice(last);
    }

    // Gives each quoted span the language it is in when that differs from
    // the text around it: a Hungarian word quoted in an English question,
    // or an English phrase quoted in a Hungarian one. force: the caller
    // knows the quotes hold a target-language answer, so an unsure guess
    // (a bare word) counts as target too; clear English is never marked
    // target.
    function _markQuotes(el, tag, force) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) {
            const n = walker.currentNode;
            if (n.parentElement && n.parentElement.closest('[data-lang-quote]')) continue;
            if (_quoteSegments(n.textContent).length) nodes.push(n);
        }
        for (const n of nodes) {
            const text = n.textContent;
            const around = n.parentElement && n.parentElement.closest('[lang]');
            const aroundLang = around ? around.getAttribute('lang') : 'en';
            const frag = document.createDocumentFragment();
            let last = 0; let changed = false;
            for (const sg of _quoteSegments(text)) {
                let g = guessLanguage(sg.inner);
                if (!g && force) g = 'target';
                const want = g === 'target' ? tag : g === 'en' ? 'en' : '';
                if (!want || want === aroundLang) continue;
                frag.appendChild(document.createTextNode(text.slice(last, sg.start)));
                const span = document.createElement('span');
                span.setAttribute('lang', want);
                span.setAttribute('data-lang-quote', '');
                span.textContent = sg.inner;
                frag.appendChild(span);
                last = sg.end;
                changed = true;
            }
            if (!changed) continue;
            frag.appendChild(document.createTextNode(text.slice(last)));
            n.parentNode.replaceChild(frag, n);
        }
    }

    // For feedback that quotes an answer the caller knows is target-language
    // ('The answer was "házban"'): marks the quoted part even when it is a
    // bare word guessLanguage() can't place.
    function markQuotedAnswer(el) {
        if (el && el.nodeType === 1) _markQuotes(el, htmlLang(), true);
    }

    function markTargetIn(root) {
        if (!root) return;
        // Text set with textContent arrives as a text node: look at its element.
        if (root.nodeType === 3) root = root.parentElement;
        if (!root || root.nodeType !== 1) return;
        const tag = htmlLang();
        const mark = el => { if (!el.hasAttribute('lang')) el.setAttribute('lang', tag); };
        const all = sel => {
            const list = [...root.querySelectorAll(sel)];
            if (root.matches && root.matches(sel)) list.unshift(root);
            return list;
        };
        all(ENGLISH_HINT_SELECTOR).forEach(el => { if (!el.hasAttribute('lang')) el.setAttribute('lang', 'en'); });
        all(TARGET_SELECTOR).forEach(mark);
        // A driller question holding a gap is the target sentence itself.
        all('.gd-question').forEach(el => { if (el.querySelector('.gd-blank')) mark(el); });
        // Each option is guessed on its own; one the guess can't place (a
        // bare form like "házban" without accents) follows its siblings when
        // they agree: target only if some sibling is target and none English.
        const guessed = all(GUESS_SELECTOR).filter(el => !el.hasAttribute('lang') || el.hasAttribute('data-lang-guess'))
            .map(el => ({ el, g: guessLanguage(el.textContent) }));
        const groupOf = new Map();
        guessed.forEach(({ el, g }) => {
            const p = el.parentElement;
            const k = groupOf.get(p) || { target: 0, en: 0 };
            if (g === 'target') k.target++; else if (g === 'en') k.en++;
            groupOf.set(p, k);
        });
        guessed.forEach(({ el, g }) => {
            const k = groupOf.get(el.parentElement);
            const v = g || (k.target && !k.en ? 'target' : '');
            if (v === 'target') { el.setAttribute('lang', tag); el.setAttribute('data-lang-guess', ''); }
            else if (v === 'en' && el.closest('[lang]') && el.closest('[lang]').getAttribute('lang') !== 'en') {
                el.setAttribute('lang', 'en'); el.setAttribute('data-lang-guess', '');
            }
        });
        // Questions are written in English or, at higher levels, in the
        // target language: guessed with their quotes left out.
        all('.lsn-question, .gd-question, .lt-q-text').forEach(el => {
            if (el.hasAttribute('lang')) return;
            if (guessLanguage(_stripQuotes(el.textContent)) === 'target') el.setAttribute('lang', tag);
        });
        all(QUOTE_SELECTOR).forEach(el => _markQuotes(el, tag));
        // A quote-bearing element may be an ancestor of the node that changed
        // (feedback text replaced inside .gd-feedback).
        const host = root.closest && root.closest(QUOTE_SELECTOR);
        if (host && host !== root) _markQuotes(host, tag);
    }
    if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
        const start = () => {
            markTargetIn(document.body);
            new MutationObserver(records => {
                for (const r of records) r.addedNodes.forEach(markTargetIn);
            }).observe(document.body, { childList: true, subtree: true });
        };
        if (document.body) start();
        else document.addEventListener('DOMContentLoaded', start);
    }

    // App-wide language-of-parts marking (WCAG 3.1.2). TARGET_SELECTOR
    // classes always hold target-language text (Library reader words, Decks
    // word lists, Workshop speaking recaps, exam hubs); GUESS_SELECTOR and
    // QUOTE_SELECTOR text is marked only where guessLanguage() is sure. An
    // observer marks them as they're added, so each renderer doesn't have
    // to. Lessons do more (options, questions, italics) in
    // markTargetLanguage() in engine/lessons.js.

    return {
        code,
        htmlLang,
        markTargetIn,
        markQuotedAnswer,
        guessLanguage,
        current: code,
        defaultCode,
        name,
        nameFor,
        languageNameFor,
        courseName,
        available,
        voices,
        content,
        key,
        set,
        profile,
        registerProfile,
        sttLocale,
        numberWords,
        speechAbbreviations,
        contentFallback,
        diacritics,
        openers,
        examLabels,
        discourseConnectors,
        canDoCues,
        targetText,
        targetLemma,
        paradigm
    };
})();

if (typeof window !== 'undefined') {
    window.Lang = Lang;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Lang;
}

