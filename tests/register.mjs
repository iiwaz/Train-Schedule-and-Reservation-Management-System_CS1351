import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'firebase/database' && context.parentURL?.includes('/src/reservationContingency.ts')) {
      return { url: new URL('./firebase-stub.mjs', import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const path = new URL(url).pathname;
    if (path.endsWith('/src/cryptoUtils.ts') || path.endsWith('/src/reservationContingency.ts')) {
      let source = readFileSync(new URL(url), 'utf8');
      if (path.endsWith('/src/cryptoUtils.ts')) {
        source = 'import.meta.env = { VITE_ENC_SECRET: process.env.RIHAL_TEST_SECRET };' + source;
      }
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    }
    return nextLoad(url, context);
  }
});
