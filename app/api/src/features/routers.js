/**
 * Loads the Express router of every admin feature that ships one.
 *
 * Kept out of features/index.js on purpose: a feature router imports
 * middleware/auth.js, which imports auth/permissions.js, which derives its
 * catalog from the registry — importing routers from the registry would close
 * that circle. The manifest therefore only MARKS that a router exists
 * (`router: true`, next to router.js in the feature's folder) and this module,
 * imported by routes/admin.js alone, does the loading.
 */
import { FEATURE_MANIFESTS } from './index.js';

/** The feature routers, in feature order. Throws naming the file on failure. */
export async function loadFeatureRouters(manifests = FEATURE_MANIFESTS) {
  const routers = [];
  for (const m of manifests) {
    if (!m.router) continue;
    try {
      const mod = await import(`./${m.key}/router.js`);
      routers.push(mod.default);
    } catch (e) {
      throw new Error(`Admin feature router src/features/${m.key}/router.js could not be loaded: ${e.message}`, { cause: e });
    }
  }
  return routers;
}
