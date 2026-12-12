const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

process.env.NODE_PATH = path.join(__dirname, 'stubs');
process.env.ZEMDOMU_SKIP_STARTUP_SCAN = '1';
Module._initPaths();
const vscode = require('vscode');
const { configuredPages, existingPageEntries } = require('../out/page-settings.js');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zmd-extension-pages-'));
  const page = path.join(root, 'Page.jsx');
  const child = path.join(root, 'Content.jsx');
  try {
    fs.writeFileSync(page, 'import Content from "./Content"; export default function Page(){return <main><h1>Product</h1><Content /></main>;}');
    fs.writeFileSync(child, 'export default function Content(){return <main><p>In stock</p></main>;}');
    const valid = configuredPages([{ route: '/product', entryFile: 'Page.jsx' }], root);
    assert.deepStrictEqual(valid.errors, []);
    assert.strictEqual(valid.pages.length, 1);
    const invalid = configuredPages([
      { route: '/escape', entryFile: '../Page.jsx' },
      { route: '/absolute', entryFile: page },
      { route: '/windows', entryFile: 'C:\\Page.jsx' },
      { route: '/source', entryFile: 'Page.html' },
      { route: 'invalid', entryFile: 'Page.jsx' },
      { route: '/same', entryFile: 'Page.jsx' },
      { route: '/same', entryFile: 'Content.jsx' },
    ], root);
    assert.strictEqual(invalid.pages.length, 1);
    assert.strictEqual(invalid.errors.length, 6);
    const missing = await existingPageEntries([{ route: '/missing', entryFile: 'Missing.jsx' }], root);
    assert.strictEqual(missing.files.length, 0);
    assert.strictEqual(missing.errors.length, 1);

    vscode.__resetAll();
    vscode.workspace.__setWorkspaceFolders([{ uri: vscode.Uri.file(root) }]);
    vscode.workspace.__setConfiguration('pages', valid.pages);
    // Only the edited child is discovered. The configured parent must still be included.
    vscode.workspace.__setFindFiles('**/*.{jsx,tsx}', [child]);
    vscode.workspace.__setFindFiles('**/*.html', []);
    vscode.workspace.__setFindFiles('**/*.vue', []);
    const extension = require('../dist/extension.js');
    const subscriptions = [];
    await extension.activate({ extensionPath: path.resolve(__dirname, '..'), subscriptions });
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    const diagnostics = vscode.languages.__getCollection('zemdomu');
    const all = [...diagnostics.get(vscode.Uri.file(child)) ?? [], ...diagnostics.get(vscode.Uri.file(page)) ?? []];
    const conflicting = all.find(item => (item.code?.value ?? item.code) === 'ZMD020');
    assert.ok(conflicting, 'Configured page should expose its composed-main conflict');
    assert.match(conflicting.message, /\/product/);
    const secondRoot = path.join(root, 'other-workspace');
    fs.mkdirSync(secondRoot);
    const secondChild = path.join(secondRoot, 'Content.jsx');
    fs.writeFileSync(path.join(secondRoot, 'Page.jsx'), fs.readFileSync(page));
    fs.writeFileSync(secondChild, 'export default function Content(){return <div><p>Independent root</p></div>;}');
    vscode.workspace.__setWorkspaceFolders([{ uri: vscode.Uri.file(root) }, { uri: vscode.Uri.file(secondRoot) }]);
    vscode.workspace.__setFindFiles('**/*.{jsx,tsx}', [child, secondChild]);
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    assert.ok((diagnostics.get(vscode.Uri.file(child)) ?? []).some(item => (item.code?.value ?? item.code) === 'ZMD020'));
    assert.ok(!(diagnostics.get(vscode.Uri.file(secondChild)) ?? []).some(item => (item.code?.value ?? item.code) === 'ZMD020'), 'Page entries must be resolved independently per root');
    fs.writeFileSync(child, 'export default function Content(){return <div><p>In stock</p></div>;}');
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    assert.ok(!(diagnostics.get(vscode.Uri.file(child)) ?? []).some(item => (item.code?.value ?? item.code) === 'ZMD020'));
    fs.writeFileSync(child, 'export default function Content(){return <div onClick={save}>Save</div>;}');
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    const keyboard = (diagnostics.get(vscode.Uri.file(child)) ?? []).find(item => (item.code?.value ?? item.code) === 'ZMD023');
    assert.ok(keyboard);
    assert.strictEqual(keyboard.code.target.toString(), 'https://zemdomu.dev/docs/requireKeyboardInteraction');
    vscode.workspace.__setConfiguration('rules.requireKeyboardInteraction', false);
    await vscode.workspace.__fireDidChangeConfiguration('zemdomu.rules.requireKeyboardInteraction');
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    assert.ok(!(diagnostics.get(vscode.Uri.file(child)) ?? []).some(item => (item.code?.value ?? item.code) === 'ZMD023'));
    // New composed-control rules must refresh through a configured parent.

    vscode.workspace.__setWorkspaceFolders([{ uri: vscode.Uri.file(root) }]);
    vscode.workspace.__setFindFiles('**/*.{jsx,tsx}', [child]);
    fs.writeFileSync(page, 'import Content from "./Content"; export default function Page(){return <main><button aria-labelledby="product-title"><Content /></button></main>;}');
    fs.writeFileSync(child, 'export default function Content(){return <a href="/more">More</a>;}');
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    const control = (diagnostics.get(vscode.Uri.file(child)) ?? []).find(item => item.code?.value === 'ZMD024');
    const reference = (diagnostics.get(vscode.Uri.file(page)) ?? []).find(item => item.code?.value === 'ZMD025');
    assert.ok(control, 'An imported link inside the configured parent button must warn');
    assert.ok(reference, 'The configured page has a missing ARIA label target');
    assert.strictEqual(control.code.target.toString(), 'https://zemdomu.dev/docs/noNestedInteractive');
    assert.strictEqual(reference.code.target.toString(), 'https://zemdomu.dev/docs/validAriaReferences');
    fs.writeFileSync(page, 'import Content from "./Content"; export default function Page(){return <main><span id="product-title">Product</span><button aria-labelledby="product-title">Save</button><Content /></main>;}');
    const pageDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(page));
    vscode.workspace.__setConfiguration('run', 'onSave');
    await vscode.workspace.__fireDidChangeConfiguration('zemdomu.run');
    // Save only the parent; a clean imported child is absent from canonical findings.
    await vscode.workspace.__fireDidSaveTextDocument(pageDocument);
    for (const file of [page, child]) assert.ok(!(diagnostics.get(vscode.Uri.file(file)) ?? []).some(item => ['ZMD024', 'ZMD025'].includes(item.code?.value)));
    fs.writeFileSync(page, 'import Content from "./Content"; export default function Page(){return <main><button aria-labelledby="missing"><Content /></button></main>;}');
    for (const name of ['noNestedInteractive', 'validAriaReferences']) {
      vscode.workspace.__setConfiguration('rules.' + name, false);
      await vscode.workspace.__fireDidChangeConfiguration('zemdomu.rules.' + name);
    }
    await vscode.commands.__execute('zemdomu.lintWorkspace');
    for (const file of [page, child]) assert.ok(!(diagnostics.get(vscode.Uri.file(file)) ?? []).some(item => ['ZMD024', 'ZMD025'].includes(item.code?.value)));
    subscriptions.forEach(item => item.dispose?.());
    console.log('Configured page integration tests passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
