// osascript -l JavaScript ax.js <app> list | press <name pattern> [which]
// Reads and presses what a Mac app shows, through the same way that screen readers use.
function run([app, command, pattern, which]) {
  const process = Application('System Events').processes.byName(app);
  const found = [], lines = [];
  const visit = (element, depth) => {
    let p = {};
    try { p = element.properties(); } catch (error) { /* it has gone */ }
    const name = [p.title, p.name, p.description, p.value].filter(x => typeof x === 'string' && x).filter((x, i, all) => all.indexOf(x) === i).join(' | ');
    if (name || /Button|CheckBox/.test(p.role)) lines.push(`${p.role}\t${p.enabled ? 'on' : 'off'}\t${name.replace(/\s+/g, ' ')}`);
    if (/Button|CheckBox/.test(p.role) && command === 'press' && new RegExp(pattern).test(name)) found.push(element);
    if (depth > 40 || p.role === 'AXMenuBar') return;
    let children = [];
    try { children = element.uiElements(); } catch (error) { /* none */ }
    for (const child of children) visit(child, depth + 1);
  };
  for (const window of process.windows()) visit(window, 0);
  if (command === 'list') return lines.join('\n');
  const element = found[Number(which || 0)];
  if (!element) throw new Error(`no ${which || 0} of ${pattern}, only ${found.length}`);
  element.actions.byName('AXPress').perform();
  return 'pressed';
}
