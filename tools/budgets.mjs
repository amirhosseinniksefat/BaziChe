/**
 * The JavaScript budgets, as a build failure rather than a paragraph.
 *
 * These numbers were written down for a long time and nothing checked any of them, while
 * `tools/blender/build.mjs` really does fail on `ATLAS_BUDGET_BYTES` - so the 3D assets had a gate
 * and the JavaScript did not. That file also records the case only a person caught: a static import
 * of `attestation.ts` "pushed that chunk from 5.7 KB to 19.8 KB, past its budget". This is what
 * would have said so.
 *
 * The four DYNAMIC-import rules are the valuable half. Each one exists for a reason written down
 * beside it, each is one keystroke from being undone, and each failure is silent: the page still
 * works, it just pays for the whole typed api client - and its top-level await on the route
 * manifest - before it can draw anything at all.
 *
 * The last check is a different kind of silence. `class={ [ ..., signal() ? 'a' : 'b' ].join(' ') }`
 * compiles to a bare `setProp`, not a `createEffect`, so the class is written once and never again:
 * correct on first render and stale forever after. Both segmented controls shipped that way - the
 * selected pill stayed on whichever option was chosen when the control mounted, while `aria-pressed`
 * moved correctly, so the markup was right and only the paint was wrong. Nothing could see it: an
 * accessibility check reads the aria. This reads every `h()` call in `frontend/src`, where the
 * binding is written as it is (the built bundle is minified, so its reads can no longer be told apart).
 * It reads each binding whole: a class array is written over several lines, and a check that read
 * one line saw only its opening bracket. And it reads the class handed to an element built inside a
 * branch (`h('span', { class: [ ... ] })`), which is bound once the same way: Badge's status pill
 * kept the colour of its first status after the status changed in place.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUNDLES, LOOKS, SHOP_COLLECTIONS } from '../backend/src/api/shop/shop.catalogue.ts';
import { SEAT_RAMPS } from '../frontend/src/engine/looks/palette.ts';
import { MOMENTS } from '../frontend/src/engine/core/sound-files.ts';
import { KINDS } from './art/chess-set.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, '.dist-frontend');
const ASSETS = join(DIST, 'assets');
const SOURCES = join(ROOT, 'frontend', 'src');

const KB = 1024;

/**
 * The first load's whole JavaScript payload: the entry plus everything it preloads, which every
 * page waits on. It was 62 KB until the route table grew (63,493 bytes against 63,488 on
 * 2026-11-12): routes are in the entry by design, every lazy page a line of it.
 *
 * The app went client-only on 2026-12-06: `main.ts` mounts with `render()` in place of the kit's
 * `bootClient`, which took hydration and the framework's server renderers out of the entry, and the
 * first load measured 45.9 KB.
 */
const INITIAL_BUDGET = 63 * KB;

/** The `/app` layout chunk, which every signed-in route waits on. */
const SHELL_BUDGET = 12 * KB;

/** Any one route's own chunk. */
const ROUTE_BUDGET = 15 * KB;

/** Each sound pack's ceiling: the shared one is fetched by every table and every toast, so it is kept smallest. */
const PACK_BUDGETS = { common: 64 * KB, cards: 64 * KB, calls: 48 * KB };

const PACK_BUDGET = 96 * KB;

const PACK_SOURCES = join(ROOT, 'frontend', 'src', 'engine', 'core', 'sound');

/** Each collection's voices, a pack for each place they are heard (`MOMENTS`): a table fetches one for every collection worn at it. */
const VOICE_BUDGET = 64 * KB;

const VOICE_SOURCES = join(PACK_SOURCES, 'looks');

/** Each bed's ceiling: a piece of music keeps more than rain or birds, which have no melody to keep whole. */
const BED_BUDGETS = { rain: 640 * KB, birds: 640 * KB };

const BED_BUDGET = 1024 * KB;

const BED_SOURCES = join(PACK_SOURCES, 'beds');

/** Each look's drawing in the shop: a card loads twelve of them at once on a phone. */
const LOOK_BUDGET = 72 * 1024;

/**
 * What a profile wears, a folder each: a list of friends can load a frame and a plate for every
 * row. A legendary frame carries layered fire, feathers or a dragon with their motion, and is
 * fetched once for every row that wears it.
 */
const PROFILE_LOOKS = {
    frames: { names: SHOP_COLLECTIONS.flatMap((collection) => [collection, `${ collection }-still`]), budget: 26 * KB },
    plates: { names: [...SHOP_COLLECTIONS], budget: 8 * KB },
    covers: { names: [...SHOP_COLLECTIONS], budget: 32 * KB }
};

/**
 * What a table draws of its owner's looks: pawns in each seat's colour, each collection's deck
 * and back, its yard, laid over its owner's corner of the Ludo board, its felt, the mat in front
 * of its owner's seat at Hokm and poker, its backgammon checkers for either side of a board and
 * its home board, the six points of its owner's home, and its chess set, twelve pieces. A
 * legendary pawn wears its collection's crest, a legendary back and checker its emblem.
 */
const TABLE_LOOKS = {
    pawns: { names: SHOP_COLLECTIONS.flatMap((collection) => Object.keys(SEAT_RAMPS).map((seat) => `${ collection }-${ seat }`)), budget: 18 * KB },
    decks: { names: [...SHOP_COLLECTIONS], budget: 224 * KB },
    backs: { names: [...SHOP_COLLECTIONS], budget: 16 * KB },
    yards: { names: [...SHOP_COLLECTIONS], budget: 12 * KB },
    felts: { names: [...SHOP_COLLECTIONS], budget: 14 * KB },
    checkers: { names: SHOP_COLLECTIONS.flatMap((collection) => [`${ collection }-light`, `${ collection }-dark`]), budget: 24 * KB },
    homes: { names: [...SHOP_COLLECTIONS], budget: 26 * KB },
    pieces: { names: SHOP_COLLECTIONS.flatMap((collection) => ['w', 'b'].flatMap((colour) => KINDS.map((kind) => `${ collection }-${ colour }${ kind }`))), budget: 24 * KB }
};

/** Each collection's sigil, beside its name in the shop and on its bundle: every page of the shop loads a dozen. */
const SHOP_MARKS = {
    sigils: { names: [...SHOP_COLLECTIONS], budget: 14 * KB }
};

/**
 * Modules that must NOT be in the first load's initial set, and why.
 *
 * The app message catalogue, the typed api client behind `features/account/lib/guards.ts`, and the wallet chooser
 * behind the sign-in are load-bearing dynamic imports. A static import of any of them puts `api.ts`
 * - and its TOP-LEVEL await on `/api/_manifest` - in front of every page's first paint.
 */
const MUST_BE_LAZY = [
    { match: /^src\/locales\/app-catalogue\.ts$/, why: 'the app message catalogue — only the shell and sign-in import it' },
    { match: /^src\/features\/account\/stores\/session\.store\.ts$/, why: 'features/account/lib/guards.ts imports session.store.ts dynamically' },
    { match: /^(\.\.\/backend\/src\/domains\/admin\/roles|src\/features\/admin\/lib\/admin-sections)\.ts$/, why: 'the admin\'s rules — features/account/lib/guards.ts imports them dynamically, or every constant a page of the admin reads from them rides in the first chunk' },
    { match: /\/connect-dialog\.component\.ts$/, why: 'the sign-in and the public profile import connect-dialog dynamically' },
    { match: /-board(\.component)?\.ts$/, why: 'a board renderer — dynamic import inside mount, only once a match is running' },
    { match: /^src\/shared\/api\/api\.ts$/, why: 'the typed api client — its top-level await fetches the route manifest' },
    { match: /^src\/locales\/fa\/site\.ts$/, why: 'the Persian site catalogue — loaded only for a Persian reader' },
    { match: /^src\/features\/games\/data\/tables\.ts$/, why: 'a table\'s rules, with the server\'s clocks and teams behind them — the public pages read their seat counts from features/games/data/seats.ts' }
];

const CHUNK_MODULES = join(DIST, '.vite', 'chunks.json');

const BOARD_BUDGET = 16 * KB;

/** Any one table's own chunk: the component a game is played in. */
const TABLE_BUDGET = 24 * KB;

/** The chunk that holds the stage every table plays on, and what the tables share beside it. */
const STAGE_BUDGET = 11 * KB;

/** The particle engine and its effect families, a chunk of its own fetched only when an effect plays. */
const VFX_BUDGET = 16 * KB;

const gzip = (name) => gzipSync(readFileSync(join(ASSETS, name))).length;

const size = (bytes) => `${ (bytes / KB).toFixed(1) } KB`;

function initialChunks()
{
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    const names = new Set();

    for (const [, href] of html.matchAll(/(?:src|href)="\/assets\/([A-Za-z0-9._-]+\.js)"/g))
    {
        names.add(href);
    }

    return [...names];
}

const problems = [];

// ---------------------------------------------------------------- the first load's payload
const initial = initialChunks();

if (initial.length === 0)
{
    problems.push('no module scripts found in dist/index.html — has the client been built?');
}

const initialBytes = initial.reduce((total, name) => total + gzip(name), 0);

if (initialBytes > INITIAL_BUDGET)
{
    const worst = initial
        .map((name) => ({ name, bytes: gzip(name) }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 5)
        .map((entry) => `${ entry.name } ${ size(entry.bytes) }`)
        .join(', ');

    problems.push(`initial JS is ${ size(initialBytes) }, over the ${ size(INITIAL_BUDGET) } budget — largest: ${ worst }`);
}

// ---------------------------------------------------------------- what must not be in it
const chunkModules = existsSync(CHUNK_MODULES) ? JSON.parse(readFileSync(CHUNK_MODULES, 'utf8')) : null;

let initialModules = 0;

if (chunkModules === null)
{
    problems.push(`${ relative(ROOT, CHUNK_MODULES) } is missing, so nothing said which modules the first load holds - this check cannot pass by finding nothing`);
}
else
{
    const built = Object.values(chunkModules).flat();
    const loaded = initial.flatMap((name) => (chunkModules[`assets/${ name }`] ?? []).map((module) => ({ name, module })));

    initialModules = loaded.length;

    for (const name of initial.filter((one) => chunkModules[`assets/${ one }`] === undefined))
    {
        problems.push(`${ name } is in the first load's initial set but not in ${ relative(ROOT, CHUNK_MODULES) }, so its modules were never read`);
    }

    for (const rule of MUST_BE_LAZY)
    {
        if (!built.some((module) => rule.match.test(module)))
        {
            problems.push(`no module in the client build matches ${ rule.match }, so the rule for ${ rule.why.split(' — ')[0] } guards nothing - has it moved?`);
        }

        for (const found of loaded.filter((one) => rule.match.test(one.module)))
        {
            problems.push(`${ found.module } is in the first load's initial set (${ found.name }) and must be lazy — ${ rule.why }`);
        }
    }
}

if (initial.length > 1)
{
    problems.push(`the first load's initial set is ${ initial.length } chunks, not one — every page loads every module the entry reaches statically, so the boot group in vite.config.ts keeps them together`);
}

// ---------------------------------------------------------------- per-chunk ceilings
const all = readdirSync(ASSETS).filter((name) => name.endsWith('.js'));

for (const name of all)
{
    const bytes = gzip(name);

    if (/^app-shell\.component-/.test(name) && bytes > SHELL_BUDGET)
    {
        problems.push(`${ name } is ${ size(bytes) }, over the ${ size(SHELL_BUDGET) } shell budget`);
    }

    if (/\.page-/.test(name) && bytes > ROUTE_BUDGET)
    {
        problems.push(`${ name } is ${ size(bytes) }, over the ${ size(ROUTE_BUDGET) } route budget`);
    }
}

// ---------------------------------------------------------------- the board renderers
//
// The scenes come from the registry rather than from a filename, so a second game's renderer is
// measured by the same rule. Each one is a dynamic import inside `mount`: it has to land in a chunk of
// its own, never in the first load's initial set and never folded into a route or a component.
const SCENES = join(ROOT, 'frontend', 'src', 'engine', 'core', 'scenes.ts');

let boardChunk = null;

if (existsSync(SCENES))
{
    const registry = readFileSync(SCENES, 'utf8');
    const games = [...registry.matchAll(/^\s{4}(\w[\w-]*):\s*async/gm)].map((one) => one[1]);
    const modules = [...registry.matchAll(/await import\('([^']+)'\)/g)].map((one) => one[1]);

    if (games.length === 0)
    {
        problems.push('engine/core/scenes.ts registers no scene, so the board checks measured nothing');
    }

    if (modules.length !== games.length)
    {
        problems.push(`engine/core/scenes.ts registers ${ games.length } scenes but ${ modules.length } dynamic imports — every scene must load its own`);
    }

    for (const specifier of modules)
    {
        const file = join(ROOT, 'frontend', 'src', 'engine', 'core', specifier.replace(/^\.\//, ''));

        if (!existsSync(file))
        {
            problems.push(`engine/core/scenes.ts imports ${ specifier }, which is not on disk`);
            continue;
        }

        const stem = specifier.split('/').pop().replace(/\.ts$/, '');
        const chunk = all.find((name) => name.startsWith(`${ stem }-`));

        if (chunk === undefined)
        {
            problems.push(`${ specifier } has no chunk of its own — it must stay behind the dynamic import in mount`);
            continue;
        }

        boardChunk = chunk;

        if (initial.includes(chunk))
        {
            problems.push(`${ chunk } is in the first load's initial set`);
        }

        if (gzip(chunk) > BOARD_BUDGET)
        {
            problems.push(`${ chunk } is ${ size(gzip(chunk)) }, over the ${ size(BOARD_BUDGET) } board budget`);
        }
    }
}

// ---------------------------------------------------------------- the tables, and the stage under them
//
// A table is the component a game is played in, and the stage is what every one of them plays on.
// The tables come from their registry, as the scenes do, so a fifth game is measured by the same
// rule. Which chunk holds a module is read from the build's own list, never guessed from a name:
// the bundler cuts the stage kit into several chunks and folds a module with one user into it.
const BOARDS = join(ROOT, 'frontend', 'src', 'features', 'games', 'components', 'boards.ts');
const STAGE = 'src/engine/core/stage/stage.ts';
const VFX = 'src/engine/core/vfx/engine.ts';

const tableBytes = [];

let stageBytes = null;
let vfxBytes = null;

if (chunkModules !== null && existsSync(BOARDS))
{
    const holding = (module) => Object.keys(chunkModules).find((chunk) => chunkModules[chunk].includes(module))?.replace(/^assets\//, '');
    const tables = [...readFileSync(BOARDS, 'utf8').matchAll(/chunk\(\(\) => import\('\.\/([^']+)'\)\)/g)].map((one) => `src/features/games/components/${ one[1] }`);

    if (tables.length === 0)
    {
        problems.push('components/games/boards.ts registers no table, so the table checks measured nothing');
    }

    for (const module of tables)
    {
        const chunk = holding(module);

        if (chunk === undefined)
        {
            problems.push(`${ module } is in no chunk of the client build - has it moved?`);
            continue;
        }

        tableBytes.push(gzip(chunk));

        if (initial.includes(chunk))
        {
            problems.push(`${ chunk } holds a table and is in the first load's initial set`);
        }

        if (gzip(chunk) > TABLE_BUDGET)
        {
            problems.push(`${ chunk } is ${ size(gzip(chunk)) }, over the ${ size(TABLE_BUDGET) } table budget`);
        }
    }

    const stage = holding(STAGE);

    if (stage === undefined)
    {
        problems.push(`${ STAGE } is in no chunk of the client build - has it moved?`);
    }
    else
    {
        stageBytes = gzip(stage);

        if (tables.some((module) => holding(module) === stage))
        {
            problems.push(`${ stage } holds the stage and a table: every table waits on the stage, so it has to be a chunk they share`);
        }

        if (initial.includes(stage))
        {
            problems.push(`${ stage } holds the stage and is in the first load's initial set`);
        }

        if (stageBytes > STAGE_BUDGET)
        {
            problems.push(`${ stage } is ${ size(stageBytes) }, over the ${ size(STAGE_BUDGET) } stage budget`);
        }
    }

    const vfx = holding(VFX);

    if (vfx === undefined)
    {
        problems.push(`${ VFX } is in no chunk of the client build - has it moved?`);
    }
    else
    {
        vfxBytes = gzip(vfx);

        if (initial.includes(vfx) || vfx === stage || tables.some((module) => holding(module) === vfx))
        {
            problems.push(`${ vfx } holds the particle engine beside the first load, the stage or a table: it is fetched only when an effect plays`);
        }

        if (vfxBytes > VFX_BUDGET)
        {
            problems.push(`${ vfx } is ${ size(vfxBytes) }, over the ${ size(VFX_BUDGET) } particle engine budget`);
        }
    }
}
else if (chunkModules !== null)
{
    problems.push('components/games/boards.ts is missing, so no table was measured - this check cannot pass by finding nothing');
}

// ---------------------------------------------------------------- class bindings that never update
let classBindsRead = 0;

const codeOf = (expression) => expression
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, (literal) => [...literal.matchAll(/\$\{([^}]*)\}/g)].map((part) => part[1]).join(' '));

const readsIn = (expression) => [...codeOf(expression).matchAll(/(\w+(?:\.\w+)*)\(\)/g)]
    .map((match) => match[1])
    .filter((read) => !/(join|filter|trim)$/.test(read));

const scanned = (source, from, stop) =>
{
    let depth = 0;
    let quote = null;

    for (let at = from; at < source.length; at += 1)
    {
        const ch = source[at];

        if (quote !== null)
        {
            if (ch === '\\')
            {
                at += 1;
            }
            else if (ch === quote)
            {
                quote = null;
            }

            continue;
        }

        if (ch === '"' || ch === "'" || ch === '`')
        {
            quote = ch;
            continue;
        }

        if ('([{'.includes(ch))
        {
            depth += 1;
        }
        else if (')]}'.includes(ch))
        {
            if (depth === 0)
            {
                return at;
            }

            depth -= 1;
        }
        else if (depth === 0 && stop(ch, at))
        {
            return at;
        }
    }

    return source.length;
};

const valueAt = (source, from) => source.slice(from, scanned(source, from, (ch) => ch === ','));

const lineAt = (source, index) => source.slice(0, index).split('\n').length;

const classesOf = (source) =>
{
    const found = [];

    for (const match of source.matchAll(/\bh\(\s*['"][\w-]+['"],\s*\{/g))
    {
        const open = match.index + match[0].length;
        const close = scanned(source, open, () => false);
        let depth = 0;
        let quote = null;

        for (let at = open; at < close; at += 1)
        {
            const ch = source[at];

            if (quote !== null)
            {
                if (ch === '\\')
                {
                    at += 1;
                }
                else if (ch === quote)
                {
                    quote = null;
                }

                continue;
            }

            if (ch === '"' || ch === "'" || ch === '`')
            {
                quote = ch;
            }
            else if ('([{'.includes(ch))
            {
                depth += 1;
            }
            else if (')]}'.includes(ch))
            {
                depth -= 1;
            }
            else if (depth === 0 && /^class: /.test(source.slice(at, at + 7)) && /[\s{,]/.test(source[at - 1]))
            {
                const value = valueAt(source, at + 7);

                found.push({ at, wrapped: /^\(\) =>/.test(value.trim()), value });
            }
        }
    }

    return found;
};

// Read from the source, where every `h()` call is written as it is: the build minifies its copy, so the
// reads a binding makes can no longer be told apart there.
const sourceFiles = readdirSync(SOURCES, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts') && !name.endsWith('.d.ts'));

for (const name of sourceFiles)
{
    const source = readFileSync(join(SOURCES, name), 'utf8');

    for (const bind of classesOf(source))
    {
        classBindsRead += 1;

        const reads = bind.wrapped ? [] : readsIn(bind.value);

        if (reads.length > 0)
        {
            problems.push(`frontend/src/${ name }:${ lineAt(source, bind.at) } binds class once from ${ reads.join(', ') } - write it as class: () => [ ... ]`);
        }
    }
}

if (classBindsRead === 0)
{
    problems.push(`no class binding was found under ${ SOURCES }, so this check measured nothing`);
}

const packNames = readdirSync(PACK_SOURCES).filter((name) => name.endsWith('.cues')).map((name) => name.slice(0, -'.cues'.length));
const voiceNames = SHOP_COLLECTIONS.flatMap((collection) => Object.keys(MOMENTS).map((place) => `${ collection }-${ place }`));
const sounds = readdirSync(ASSETS).filter((name) => name.endsWith('.cues'));
const builtOf = (pack) => sounds.filter((name) => new RegExp(`^${ pack }-[\\w-]+\\.cues$`).test(name));
const voiceFiles = sounds.filter((name) => voiceNames.some((voice) => builtOf(voice).includes(name)));
const soundTotal = sounds.filter((name) => !voiceFiles.includes(name)).reduce((sum, name) => sum + statSync(join(ASSETS, name)).size, 0);
const voiceTotal = voiceFiles.reduce((sum, name) => sum + statSync(join(ASSETS, name)).size, 0);
const voiceSources = readdirSync(VOICE_SOURCES).filter((name) => name.endsWith('.cues')).map((name) => name.slice(0, -'.cues'.length));

for (const voice of voiceNames.filter((name) => !voiceSources.includes(name)))
{
    problems.push(`the ${ voice } voices are missing from frontend/src/engine/core/sound/looks; npm run tools:voices draws them`);
}

for (const stray of voiceSources.filter((name) => !voiceNames.includes(name)))
{
    problems.push(`frontend/src/engine/core/sound/looks holds ${ stray }.cues, which are no collection's voices`);
}

for (const voice of voiceNames)
{
    const built = builtOf(voice);

    if (built.length !== 1)
    {
        problems.push(`${ built.length } copies of the ${ voice } voices reached dist/assets, expected exactly one`);
    }
    else if (statSync(join(ASSETS, built[0])).size > VOICE_BUDGET)
    {
        problems.push(`the ${ voice } voices are ${ size(statSync(join(ASSETS, built[0])).size) }, over ${ size(VOICE_BUDGET) }`);
    }
}

for (const pack of packNames)
{
    const built = sounds.filter((name) => new RegExp(`^${ pack }-[\\w-]+\\.cues$`).test(name));
    const ceiling = PACK_BUDGETS[pack] ?? PACK_BUDGET;

    if (built.length !== 1)
    {
        problems.push(`${ built.length } copies of the ${ pack } sound pack reached dist/assets, expected exactly one`);
    }
    else if (statSync(join(ASSETS, built[0])).size > ceiling)
    {
        problems.push(`the ${ pack } sound pack is ${ size(statSync(join(ASSETS, built[0])).size) }, over ${ size(ceiling) }`);
    }
}

if (sounds.some((name) => !voiceFiles.includes(name) && !packNames.some((pack) => builtOf(pack).includes(name))))
{
    problems.push('a sound pack reached dist/assets that frontend/src/engine/core/sound does not hold');
}

const bedNames = readdirSync(BED_SOURCES).filter((name) => name.endsWith('.bed')).map((name) => name.slice(0, -'.bed'.length));
const beds = readdirSync(ASSETS).filter((name) => name.endsWith('.bed'));
const bedTotal = beds.reduce((sum, name) => sum + statSync(join(ASSETS, name)).size, 0);

for (const bed of bedNames)
{
    const built = beds.filter((name) => new RegExp(`^${ bed }-[\\w-]+\\.bed$`).test(name));
    const ceiling = BED_BUDGETS[bed] ?? BED_BUDGET;

    if (built.length !== 1)
    {
        problems.push(`${ built.length } copies of the ${ bed } bed reached dist/assets, expected exactly one`);
    }
    else if (statSync(join(ASSETS, built[0])).size > ceiling)
    {
        problems.push(`the ${ bed } bed is ${ size(statSync(join(ASSETS, built[0])).size) }, over ${ size(ceiling) }`);
    }
}

if (beds.some((name) => !bedNames.some((bed) => new RegExp(`^${ bed }-[\\w-]+\\.bed$`).test(name))))
{
    problems.push('a bed reached dist/assets that frontend/src/engine/core/sound/beds does not hold');
}

const lookIds = [...LOOKS, ...BUNDLES].map((item) => item.id);
const LOOK_FILES = join(DIST, 'looks');
const lookFiles = existsSync(LOOK_FILES) ? readdirSync(LOOK_FILES) : [];
const lookTotal = lookFiles.reduce((sum, name) => sum + statSync(join(LOOK_FILES, name)).size, 0);

for (const id of lookIds)
{
    const path = join(LOOK_FILES, `${ id }.svg`);

    if (!existsSync(path))
    {
        problems.push(`looks/${ id }.svg is missing - run npm run tools:looks`);
    }
    else if (statSync(path).size > LOOK_BUDGET)
    {
        problems.push(`looks/${ id }.svg is ${ size(statSync(path).size) }, over ${ size(LOOK_BUDGET) }`);
    }
}

for (const name of lookFiles)
{
    if (!lookIds.includes(name.replace(/\.svg$/, '')))
    {
        problems.push(`looks/${ name } is a look the shop does not sell`);
    }
}

const drawnIn = (folders) =>
{
    let count = 0;
    let total = 0;

    for (const [folder, { names, budget }] of Object.entries(folders))
    {
        const into = join(DIST, folder);
        const present = existsSync(into) ? readdirSync(into) : [];

        for (const name of names)
        {
            const path = join(into, `${ name }.svg`);

            if (!existsSync(path))
            {
                problems.push(`${ folder }/${ name }.svg is missing - run npm run tools:looks`);
            }
            else if (statSync(path).size > budget)
            {
                problems.push(`${ folder }/${ name }.svg is ${ size(statSync(path).size) }, over ${ size(budget) }`);
            }
        }

        for (const name of present)
        {
            if (!names.includes(name.replace(/\.svg$/, '')))
            {
                problems.push(`${ folder }/${ name } is no collection's drawing`);
            }
            total += statSync(join(into, name)).size;
        }

        count += present.length;
    }

    return { count, total };
};

const profile = drawnIn(PROFILE_LOOKS);
const table = drawnIn(TABLE_LOOKS);
const marks = drawnIn(SHOP_MARKS);

if (readdirSync(ASSETS).some((name) => /.(mp3|ogg|wav|m4a)$/.test(name)))
{
    problems.push('an audio file with a media extension reached dist/assets - a download manager grabs those and hands the page an empty 204');
}

// ---------------------------------------------------------------- say what was measured, always
const shell = all.find((name) => /^app-shell\.component-/.test(name));
const pages = all.filter((name) => /\.page-/.test(name)).map((name) => gzip(name));

console.log(`  initial JS   ${ size(initialBytes) } / ${ size(INITIAL_BUDGET) }  (${ initial.length } chunks)`);
console.log(`  kept lazy    ${ MUST_BE_LAZY.length } rules over the ${ initialModules } modules those chunks hold`);
console.log(`  app shell    ${ shell === undefined ? 'absent' : size(gzip(shell)) } / ${ size(SHELL_BUDGET) }`);
console.log(`  routes       ${ pages.length } chunks, largest ${ size(Math.max(0, ...pages)) } / ${ size(ROUTE_BUDGET) }`);
console.log(`  board        ${ boardChunk === null ? 'absent' : size(gzip(boardChunk)) } / ${ size(BOARD_BUDGET) }`);
console.log(`  tables       ${ tableBytes.length } chunks, largest ${ size(Math.max(0, ...tableBytes)) } / ${ size(TABLE_BUDGET) }`);
console.log(`  stage        ${ stageBytes === null ? 'absent' : size(stageBytes) } / ${ size(STAGE_BUDGET) }`);
console.log(`  vfx          ${ vfxBytes === null ? 'absent' : size(vfxBytes) } / ${ size(VFX_BUDGET) }`);
console.log(`  sounds       ${ sounds.length - voiceFiles.length } packs, ${ size(soundTotal) } in all, none over its ceiling`);
console.log(`  voices       ${ voiceFiles.length } packs, ${ size(voiceTotal) } in all, none over ${ size(VOICE_BUDGET) }`);
console.log(`  beds         ${ beds.length } ${ beds.length === 1 ? 'bed' : 'beds' }, ${ size(bedTotal) } in all, none over its ceiling`);
console.log(`  looks        ${ lookFiles.length } drawings, ${ size(lookTotal) } in all, none over ${ size(LOOK_BUDGET) }`);
console.log(`  profile      ${ profile.count } frames, plates and covers, ${ size(profile.total) } in all, none over its folder's ceiling`);
console.log(`  table looks  ${ table.count } pawns, decks, backs, yards, felts, checkers, home boards and chess pieces, ${ size(table.total) } in all, none over its folder's ceiling`);
console.log(`  sigils       ${ marks.count } sigils, ${ size(marks.total) } in all, none over ${ size(SHOP_MARKS.sigils.budget) }`);
console.log(`  class binds  ${ classBindsRead } read, ${ problems.length === 0 ? 'every one that reads a signal effect-wrapped' : 'see below' }`);

if (problems.length > 0)
{
    console.error('\n  build refused:\n');
    for (const problem of problems)
    {
        console.error(`    - ${ problem }`);
    }
    console.error('');
    process.exit(1);
}

console.log('  ✓ within budget');
