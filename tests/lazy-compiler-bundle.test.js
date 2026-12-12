const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

process.env.NODE_PATH = path.join(__dirname, 'stubs');
process.env.ZEMDOMU_SKIP_STARTUP_SCAN = '1';
Module._initPaths();
const vscode = require('vscode');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zemdomu-lazy-compiler-'));
  const page = path.join(root, 'Page.tsx');
  const compiler = require.resolve('../dist/typescript.js');
  const subscriptions = [];
  try {
    fs.writeFileSync(page, 'export default function Page(){return <img src="portrait.png" />}');
    vscode.workspace.__setWorkspaceFolders([{ uri: vscode.Uri.file(root) }]);
    vscode.workspace.__setConfiguration('pages', [{ route: '/product', entryFile: 'Page.tsx' }]);
    vscode.workspace.__setFindFiles('**/*.{jsx,tsx}', [page]);
    const extension = require('../dist/extension.js');
    await extension.activate({ extensionPath: path.resolve(__dirname, '..'), subscriptions });
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    const diagnostics = vscode.languages.__getCollection('zemdomu');
    const codes = file => (diagnostics.get(vscode.Uri.file(file)) ?? []).map(item => item.code?.value ?? item.code);
    assert.ok(codes(page).includes('ZMD004'), 'Standalone scan still reports missing alt text');
    assert.equal(require.cache[compiler], undefined, 'Standalone scans leave the compiler unloaded');

    fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { baseUrl: '.', paths: { '@ui/*': ['./*'] } },
    }));
    const content = path.join(root, 'Content.tsx');
    fs.writeFileSync(content, 'export default function Content(){return <main><p>In stock</p></main>}');
    fs.writeFileSync(page, 'import Content from "@ui/Content"; export default function Page(){return <main><h1>Product</h1><Content /></main>}');
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    assert.ok(require.cache[compiler], 'The configured scan loads the packaged compiler');
    assert.ok([...codes(page), ...codes(content)].includes('ZMD020'), 'The aliased component contributes to the configured page');
    assert.ok(!codes(page).includes('ZMD004'), 'The rescan clears the previous finding');
    console.log('Lazy compiler bundle passed');
  } finally {
    subscriptions.forEach(item => item.dispose?.());
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
