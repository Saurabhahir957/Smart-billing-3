const CODE39 = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw',
  C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
  G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww',
  O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
  S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw',
  W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '*': 'nwnnwnwnn',
};

function generateProductBarcode() {
  const timePart = Date.now().toString(36).toUpperCase();
  const randomPart = Math.floor(Math.random() * 36 ** 4).toString(36).toUpperCase().padStart(4, '0');
  return `SBP${timePart}${randomPart}`;
}

function buildCode39Svg(value, height = 72) {
  const code = String(value || '').toUpperCase();
  if (!code || !/^[A-Z0-9-]+$/.test(code)) {
    throw new Error('Barcode supports A-Z, 0-9 and hyphen only.');
  }
  const narrow = 2;
  const wide = 5;
  const quiet = 12;
  let x = quiet;
  const bars = [];
  for (const char of `*${code}*`) {
    const pattern = CODE39[char];
    if (!pattern) throw new Error(`Unsupported Code 39 character: ${char}`);
    for (let i = 0; i < pattern.length; i += 1) {
      const width = pattern[i] === 'w' ? wide : narrow;
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${width}" height="${height}" fill="#000"/>`);
      x += width;
    }
    x += narrow;
  }
  const totalWidth = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="Barcode ${code}">${bars.join('')}</svg>`;
}

module.exports = { generateProductBarcode, buildCode39Svg };
