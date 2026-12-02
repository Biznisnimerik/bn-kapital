/** Hash router: #/path/segments?query (the query part is for links like #/verify?no=…&code=… from receipt QR codes). */
const parse = () => {
  const h = location.hash.replace(/^#/, '') || '/', i = h.indexOf('?');
  return { path: (i < 0 ? h : h.slice(0, i)) || '/', query: new URLSearchParams(i < 0 ? '' : h.slice(i + 1)) };
};
class Router {
  path = $state(parse().path);
  query = $state.raw(parse().query);
  constructor() { addEventListener('hashchange', () => { const p = parse(); this.path = p.path; this.query = p.query; }); }
  go(p: string) { location.hash = p; }
  get segs() { return this.path.split('/').filter(Boolean); }
}
export const router = new Router();
