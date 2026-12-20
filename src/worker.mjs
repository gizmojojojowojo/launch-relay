import { handle } from './http.mjs';
import { d1 } from './db.mjs';
export default { fetch: (req, env) => handle(req, d1(env.DB), env) };
