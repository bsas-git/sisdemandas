/* Gera css/app.css a partir das classes usadas no HTML e no JS. Só é preciso ao mudar o visual.
 * Uso: npm install && npm run css */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const raiz = path.join(__dirname, '..'), mod = path.join(raiz, 'node_modules'), l = f => fs.readFileSync(f, 'utf8');
fs.copyFileSync(path.join(mod, '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'), path.join(raiz, 'css/fonts/inter.woff2'));
fs.copyFileSync(path.join(mod, '@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2'), path.join(raiz, 'css/fonts/fa-solid-900.woff2'));
const fontes = ['index.html', 'js/app.js', 'js/base.js', 'js/telas.js', 'js/relatorio.js'].map(f => l(path.join(raiz, f))).join(' ');
const todos = l(path.join(mod, '@fortawesome/fontawesome-free/css/all.css'));
const icones = [...new Set(fontes.match(/fa-[a-z0-9-]+/g))].filter(n => n !== 'fa-solid').map(n => {
  const m = new RegExp(`\\.${n}::before[^{]*\\{\\s*content: ("[^"]+")`).exec(todos);
  if (!m) throw new Error('Ícone inexistente: ' + n);
  return `.${n}::before{content:${m[1]}}`;
});
const tmp = path.join(__dirname, '.app.tmp.css');
fs.writeFileSync(tmp, `.fa-solid{font-family:"Font Awesome 6 Free";font-weight:900;font-style:normal;line-height:1;display:inline-block;-webkit-font-smoothing:antialiased}\n${icones.join('\n')}\n${l(path.join(__dirname, 'app.src.css'))}`);
try { execFileSync(process.execPath, [path.join(mod, 'tailwindcss/lib/cli.js'), '-i', tmp, '-o', path.join(raiz, 'css/app.css'), '--minify', '--content', `${raiz}/index.html,${raiz}/js/*.js`], { stdio: 'inherit' }); } finally { fs.unlinkSync(tmp); }
