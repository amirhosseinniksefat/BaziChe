import { describe, expect, it } from 'vitest';

/**
 * The UI layer rule (`skills/frontend-ui`): only `shared/ui` builds HTML. Everything above it, a
 * feature's components and pages, composes `shared/ui`'s pieces and never makes an element itself.
 *
 * The app is moving over a file at a time. A file in `COMPOSED` has moved, and stays moved: no
 * `h()`, no tag from `tags.ts`, and no class of its own. And the tags are the UI layer's tools, so
 * nothing outside `shared/ui` imports them, or the rule would be broken in a new spelling.
 */
const COMPOSED = [
    'features/account/pages/onboarding.page.ts',
    'features/account/components/connect-dialog.component.ts',
    'features/wallet/pages/diamonds.page.ts',
    'features/wallet/pages/diamond-pay.page.ts',
    'features/games/components/live-tables.component.ts'
];

const SOURCES = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const sourceOf = (file: string) => SOURCES[`../src/${ file }`];

/** What makes a file build HTML itself, as `[why, found]`. */
const buildsHtml = (source: string) => [
    ['imports h', /import\s*\{[^}]*\bh\b[^}]*\}\s*from\s*'azerothjs'/.test(source)],
    ['calls h()', /(?<![\w$.])h\(\s*['"`]/.test(source)],
    ['imports tags.ts', /from\s*'[^']*\/tags\.ts'/.test(source)],
    ['writes a class', /(?<![\w$-])class\s*:/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))]
].filter(([, found]) => found).map(([why]) => why as string);

describe('the UI layer', () =>
{
    it('is how every composed file is built: from shared/ui, with no element or class of its own', () =>
    {
        const problems = COMPOSED.flatMap((file) =>
        {
            const source = sourceOf(file);

            return source === undefined ? [`${ file } is not there`] : buildsHtml(source).map((why) => `${ file } ${ why }`);
        });

        expect(problems).toEqual([]);
    });

    it('names its pieces plainly, without .component', () =>
    {
        expect(Object.keys(SOURCES).filter((file) => file.startsWith('../src/shared/ui/') && file.endsWith('.component.ts'))).toEqual([]);
    });

    it('alone holds the tags', () =>
    {
        const outside = Object.entries(SOURCES)
            .filter(([file, source]) => !file.startsWith('../src/shared/ui/') && /from\s*'[^']*\/shared\/ui\/tags\.ts'/.test(source))
            .map(([file]) => file);

        expect(outside).toEqual([]);
    });

    it('is checked by rules that see what they are meant to', () =>
    {
        expect(buildsHtml(`import { h, Show } from 'azerothjs';`)).toEqual(['imports h']);
        expect(buildsHtml(`return h('div', null);`)).toEqual(['calls h()']);
        expect(buildsHtml(`import { div } from '../../../shared/ui/tags.ts';`)).toEqual(['imports tags.ts']);
        expect(buildsHtml(`Icon({ name: 'x', class: 'opacity-60' })`)).toEqual(['writes a class']);
        expect(buildsHtml(`// a class: in a comment\nScreen({ title: 'x', children: [] })`)).toEqual([]);
        expect(buildsHtml(`Card({ onSubmit: start, children: shown() })`)).toEqual([]);
    });
});
