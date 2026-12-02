const parse = () => location.hash.replace(/^#/, '') || '/';
class Router {
  path = $state(parse());
  constructor() { addEventListener('hashchange', () => (this.path = parse())); }
  go(p: string) { location.hash = p; }
  get segs() { return this.path.split('/').filter(Boolean); }
}
export const router = new Router();
