const fs = require('fs');
const content = fs.readFileSync('C:/Projects/Kilo/Workspaces/Apps Hub/public/assets/aistudio/My-Apps-Hub_f6c97383.html', 'utf8');
const scriptStart = content.indexOf('<script>');
const scriptEnd = content.indexOf('</script>');
const script = content.slice(scriptStart + 8, scriptEnd);

let braceCount = 0;
let inString = false;
let stringChar = '';
let inTemplate = false;
let inComment = false;
let inRegex = false;

const lines = script.split('\n');
for (let lineNum = 0; lineNum < lines.length; lineNum++) {
  const line = lines[lineNum];
  let lineBraceChange = 0;
  
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const prev = i > 0 ? line[i-1] : '';
    const next = i < line.length - 1 ? line[i+1] : '';
    
    // Handle comments
    if (!inString && !inTemplate && !inRegex && ch === '/' && next === '/') {
      break;
    }
    
    // Handle strings
    if (!inTemplate && !inRegex && (ch === '"' || ch === "'")) {
      if (!inString) {
        inString = true;
        stringChar = ch;
      } else if (ch === stringChar && prev !== '\\') {
        inString = false;
      }
      continue;
    }
    if (inString) continue;
    
    // Handle template literals
    if (!inRegex && ch === '`') {
      inTemplate = !inTemplate;
      continue;
    }
    if (inTemplate) continue;
    
    // Handle regex literals
    if (!inString && !inTemplate && !inRegex && ch === '/' && prev !== '/' && prev !== '*' && prev !== '=' && prev !== '(' && prev !== ',' && prev !== ':' && prev !== '?' && prev !== '&' && prev !== '|' && prev !== '!' && prev !== '{' && prev !== '[' && prev !== ';') {
      inRegex = true;
      continue;
    }
    if (inRegex) {
      if (ch === '/' && prev !== '\\') {
        inRegex = false;
      }
      continue;
    }
    
    if (ch === '{') {
      braceCount++;
      lineBraceChange++;
    }
    if (ch === '}') {
      braceCount--;
      lineBraceChange--;
    }
  }
  
  if (lineBraceChange !== 0) {
    console.log(`Line ${lineNum+1} (${lineBraceChange > 0 ? '+' : ''}${lineBraceChange}) braces=${braceCount}: ${line.trim().slice(0, 80)}`);
  }
  
  if (braceCount < 0) {
    console.log(`NEGATIVE at line ${lineNum+1}!`);
    break;
  }
}

console.log('Final braces:', braceCount);