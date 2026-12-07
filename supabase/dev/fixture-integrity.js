const { createHash } = require('node:crypto');

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function scanFixture(input) {
  const source = input.replace(/\r\n?/g, '\n');
  const cases = [];
  let current;
  let statementStart = true;
  let position = 0;
  const tokens = /[ \t\n\f\v]+|--[^\n]*|\/\*|[eE]'|'|"|\$(?:[a-z_\u0080-\uffff][a-z_0-9\u0080-\uffff]*)?\$|[a-z_\u0080-\uffff][a-z_0-9$\u0080-\uffff]*|./iy;
  const quoted = /'(?:''|[^'])*'|"(?:\"\"|[^"])*"/y;
  const escapeString = /[eE]'(?:\\[\s\S]|''|[^'\\])*'/y;
  function finish(end) {
    if (!current) return;
    if (!current.tokens.length) throw new Error('Empty SQL fixture case');
    if (current.tokens.at(-1) === ';') current.tokens.pop();
    cases.push({ title: current.title, sql: source.slice(current.start, end), bodyHash: hash(current.tokens) });
  }
  while (position < source.length) {
    tokens.lastIndex = position;
    const [token] = tokens.exec(source);
    const start = position;
    position = tokens.lastIndex;
    if (!token.trim()) continue;
    if (token.startsWith('--')) {
      if ((start === 0 || source[start - 1] === '\n') && token.startsWith('-- test: ')) {
        finish(start);
        const title = token.slice('-- test: '.length).trim();
        if (!title) throw new Error('Empty SQL fixture title');
        current = { title, start: position + 1, tokens: [] };
        statementStart = true;
      }
      continue;
    }
    if (token === '/*') {
      let depth = 1;
      const delimiters = /\/\*|\*\//g;
      delimiters.lastIndex = position;
      while (depth) {
        const match = delimiters.exec(source);
        if (!match) throw new Error('Unterminated SQL comment');
        depth += match[0] === '/*' ? 1 : -1;
      }
      position = delimiters.lastIndex;
      continue;
    }
    if (!current) throw new Error('SQL before first fixture case');
    if (token === ';') {
      if (!statementStart) current.tokens.push(token);
      statementStart = true;
      continue;
    }
    if (statementStart && /^(begin|start|commit|end|rollback|abort|prepare)$/i.test(token)) {
      throw new Error('Transaction control in SQL fixture case');
    }
    statementStart = false;
    if (token.startsWith('$') && token.endsWith('$') && token.length > 1) {
      const end = source.indexOf(token, position);
      if (end < 0) throw new Error('Unterminated SQL dollar quote');
      position = end + token.length;
    } else if (/^(?:[eE]?'|")$/.test(token)) {
      const pattern = token.length > 1 ? escapeString : quoted;
      pattern.lastIndex = start;
      if (!pattern.exec(source)) throw new Error('Unterminated SQL quote');
      position = pattern.lastIndex;
    }
    current.tokens.push(source.slice(start, position));
  }
  finish(source.length);
  if (!cases.length || new Set(cases.map(({ title }) => title)).size !== cases.length) {
    throw new Error('Missing SQL cases or duplicate fixture titles');
  }
  return cases;
}

function fixtureFingerprint(cases) {
  return hash(cases.map(({ title, sql }) => [title, sql]));
}

module.exports = { scanFixture, fixtureFingerprint };
