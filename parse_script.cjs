const fs = require('fs');
const acorn = require('acorn');

const content = fs.readFileSync('C:/Projects/Kilo/Workspaces/Apps Hub/public/assets/aistudio/My-Apps-Hub_f6c97383.html', 'utf8');
const scriptStart = content.indexOf('<script>');
const scriptEnd = content.indexOf('</script>');
const script = content.slice(scriptStart + 8, scriptEnd);

try {
  acorn.parse(script, { ecmaVersion: 2022 });
  console.log('Script parses OK');
} catch (e) {
  console.log('Syntax error:', e.message);
  console.log('Position:', e.pos);
  console.log('Line:', e.loc?.line, 'Column:', e.loc?.column);
  console.log('Context:', script.slice(Math.max(0, e.pos - 100), e.pos + 100));
}