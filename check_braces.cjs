const fs = require('fs');
const content = fs.readFileSync('C:/Projects/Kilo/Workspaces/Apps Hub/public/assets/aistudio/My-Apps-Hub_f6c97383.html', 'utf8');
const scriptStart = content.indexOf('<script>');
const scriptEnd = content.indexOf('</script>');
const script = content.slice(scriptStart + 8, scriptEnd);

let braceCount = 0;
let parenCount = 0;
let bracketCount = 0;
let inString = false;
let stringChar = '';
let inTemplate = false;
let inComment = false;

for (let i = 0; i < script.length; i++) {
  const ch = script[i];
  const next = script[i+1];
  
  // Handle comments
  if (!inString && !inTemplate && ch === '/' && next === '/') {
    inComment = true;
    continue;
  }
  if (inComment && ch === '\n') {
    inComment = false;
    continue;
  }
  if (inComment) continue;
  
  // Handle strings
  if (!inTemplate && (ch === '"' || ch === "'")) {
    if (!inString) {
      inString = true;
      stringChar = ch;
    } else if (ch === stringChar && script[i-1] !== '\\') {
      inString = false;
    }
    continue;
  }
  if (inString) continue;
  
  // Handle template literals
  if (ch === '`') {
    inTemplate = !inTemplate;
    continue;
  }
  if (inTemplate) continue;
  
  // Count braces, parens, brackets
  if (ch === '{') braceCount++;
  if (ch === '}') braceCount--;
  if (ch === '(') parenCount++;
  if (ch === ')') parenCount--;
  if (ch === '[') bracketCount++;
  if (ch === ']') bracketCount--;
  
  if (braceCount < 0 || parenCount < 0 || bracketCount < 0) {
    console.log('Negative count at position', i, ':', script.slice(Math.max(0,i-50), i+50));
    break;
  }
}

console.log('Final counts - braces:', braceCount, 'parens:', parenCount, 'brackets:', bracketCount);