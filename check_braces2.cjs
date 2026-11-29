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
let inRegex = false;

for (let i = 0; i < script.length; i++) {
  const ch = script[i];
  const prev = script[i-1];
  const next = script[i+1];
  
  // Handle comments
  if (!inString && !inTemplate && !inRegex && ch === '/' && next === '/') {
    inComment = true;
    continue;
  }
  if (inComment && ch === '\n') {
    inComment = false;
    continue;
  }
  if (inComment) continue;
  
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
  
  // Handle regex literals (simplified: starts with / not after identifier)
  if (!inString && !inTemplate && !inRegex && ch === '/' && prev !== '/' && prev !== '*' && prev !== '=' && prev !== '(' && prev !== ',' && prev !== ':' && prev !== '?' && prev !== '&' && prev !== '|' && prev !== '!' && prev !== '{' && prev !== '[' && prev !== ';' && prev !== '\n' && prev !== '\r') {
    // This might be a regex literal
    inRegex = true;
    continue;
  }
  if (inRegex) {
    if (ch === '/' && prev !== '\\') {
      inRegex = false;
    }
    continue;
  }
  
  // Count braces, parens, brackets
  if (ch === '{') braceCount++;
  if (ch === '}') braceCount--;
  if (ch === '(') parenCount++;
  if (ch === ')') parenCount--;
  if (ch === '[') bracketCount++;
  if (ch === ']') bracketCount--;
  
  if (braceCount < 0 || parenCount < 0 || bracketCount < 0) {
    console.log('Negative count at position', i, 'brace:', braceCount, 'paren:', parenCount, 'bracket:', bracketCount);
    console.log('Context:', script.slice(Math.max(0,i-100), i+100));
    break;
  }
}

console.log('Final counts - braces:', braceCount, 'parens:', parenCount, 'brackets:', bracketCount);