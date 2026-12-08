/* The browser build concatenates the same world sources. Keep the ranked bots on its seeded terrain and physics. */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..', '..');
const sources = ['01_core', '01c_draw64', '01f_slime_shapes', '01g_bat_hitboxes', '02_world', '03_draw'].map(file =>
  fs.readFileSync(path.join(root, 'game', 'src', file + '.tsx'), 'utf8')
    .replace(/^import.*\n/, '').replace(/^warmUiImages\(\);$/m, ''));
const prelude = 'var ART64 = {}; function t(key) { return key; }';
const bridge = fs.readFileSync(path.join(__dirname, 'ranked-sim.ts'), 'utf8');
const { outputText } = ts.transpileModule([prelude, ...sources, bridge].join('\n'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const out = path.join(__dirname, '..', 'dist');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'ranked-sim.js'), outputText);
