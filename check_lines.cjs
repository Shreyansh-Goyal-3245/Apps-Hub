const fs = require('fs');
const content = fs.readFileSync('C:/Projects/Kilo/Workspaces/Apps Hub/public/assets/aistudio/My-Apps-Hub_f6c97383.html', 'utf8');
const scriptStart = content.indexOf('<script>');
const scriptEnd = content.indexOf('</script>');
const script = content.slice(scriptStart + 8, scriptEnd);

const lines = script.split('\n');
for (let i = 0; i < 50; i++) {
  console.log((i+1).toString().padStart(3), ':', lines[i]);
}