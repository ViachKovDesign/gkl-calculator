import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const modules = {
  name: 'compiled-modules',
  setup(builder) {
    builder.onResolve({filter: /^\.\/[a-z]+\.js$/}, args => ({
      namespace: 'calculator',
      path: args.path.slice(2)
    }));
    builder.onLoad({filter: /./, namespace: 'calculator'}, async args => ({
      contents: await readFile(new URL('../.compiled/' + args.path, import.meta.url), 'utf8'),
      loader: 'js'
    }));
  }
};

const [template, css, app] = await Promise.all([
  readFile('index.html', 'utf8'),
  readFile('styles.css', 'utf8'),
  build({ entryPoints: ['./main.js'], target: 'es2022', bundle: true, format: 'iife',
    plugins: [modules], tsconfigRaw: {}, legalComments: 'none', minify: false, write: false })
]);
const html = template
  .replace('<link rel="stylesheet" href="./styles.css">', () => '<style>\n' + css + '</style>')
  .replace('<script type="module" src="./js/main.js"></script>', () =>
    '<script>\n' + app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
await mkdir('docs', { recursive: true });
await writeFile('docs/index.html', html);
await writeFile('docs/.nojekyll', '');
