const norm = p => { const out = []; for (const s of p.split('/')) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s); } return '/' + out.join('/'); };
export const join = (...a) => norm(a.join('/')), resolve = join, normalize = norm;
export const dirname = p => norm(p).replace(/\/[^/]*$/, '') || '/';
export const extname = p => (p.match(/\.[^./]*$/) || [''])[0];
export default { join, resolve, normalize, dirname, extname };
