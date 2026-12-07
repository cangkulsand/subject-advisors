import { authorize, authJson, handleAuthRequest } from '../modules/auth';
import type { AuthDependencies } from '../modules/auth/contracts';
import { isSmpImportPath } from '../modules/records/smp-import/routes';
export type FeatureHandler = (request: Request) => Promise<Response | null>;
export interface IntegratedServices { auth: AuthDependencies; profile?: FeatureHandler; offerings?: FeatureHandler; pathway?: FeatureHandler; admin?: FeatureHandler; forecasting?: FeatureHandler; curriculum?: FeatureHandler; graduation?: FeatureHandler; planning?: FeatureHandler }
/** Owners retain validation/authorization inside their handlers. No business logic here. */
export async function dispatchIntegratedRequest(request: Request, services: IntegratedServices): Promise<Response> {
  const path = new URL(request.url).pathname;
  const auth = await handleAuthRequest(request, services.auth);
  if (auth) return auth;
  if (path === '/api/admin' || path.startsWith('/api/admin/')) {
    if (services.admin) return await services.admin(request) ?? authJson({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }, 404);
    await authorize(request, services.auth, { roles: ['SYSTEM_ADMIN'] });
    return authJson({ error: { code: 'ADMIN_UNAVAILABLE', message: 'Administration is not available.' } }, 503);
  }
  if (path === '/api/coordinator' || path.startsWith('/api/coordinator/')) {
    if (services.forecasting) return await services.forecasting(request) ?? authJson({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }, 404);
    await authorize(request, services.auth, { roles: ['COORDINATOR'] });
    return authJson({ error: { code: 'FORECASTING_UNAVAILABLE', message: 'Forecasting is not available.' } }, 503);
  }
  const curriculumRoute = path === '/api/p001-sprint2/curricula' || path.startsWith('/api/p001-sprint2/curricula/');
  if (curriculumRoute) {
    if (services.curriculum) return await services.curriculum(request) ?? authJson({ error: { code: 'FEATURE_ROUTE_UNAVAILABLE', message: 'This academic service is temporarily unavailable.' } }, 503);
    await authorize(request, services.auth, { roles: ['SYSTEM_ADMIN'] });
    return authJson({ error: { code: 'FEATURE_NOT_INSTALLED', message: 'This academic service is not available yet.' } }, 503);
  }
  if (path === '/api/p001-sprint2/progress') {
    if (services.curriculum) return await services.curriculum(request) ?? authJson({ error: { code: 'FEATURE_ROUTE_UNAVAILABLE', message: 'This academic service is temporarily unavailable.' } }, 503);
    await authorize(request, services.auth, { roles: ['STUDENT'] });
    return authJson({ error: { code: 'FEATURE_NOT_INSTALLED', message: 'This academic service is not available yet.' } }, 503);
  }
  if (path === '/api/graduation-check' || path === '/api/graduation-check/confirmations') {
    if (services.graduation) return await services.graduation(request) ?? authJson({ error: { code: 'FEATURE_ROUTE_UNAVAILABLE', message: 'This academic service is temporarily unavailable.' } }, 503);
    await authorize(request, services.auth, { roles: ['STUDENT'] });
    return authJson({ error: { code: 'FEATURE_NOT_INSTALLED', message: 'This academic service is not available yet.' } }, 503);
  }
  if (path === '/api/planning/input' || path === '/api/planning/scenario') {
    if (services.planning) return await services.planning(request) ?? authJson({ error: { code: 'FEATURE_ROUTE_UNAVAILABLE', message: 'This academic service is temporarily unavailable.' } }, 503);
    await authorize(request, services.auth, { roles: ['STUDENT'] });
    return authJson({ error: { code: 'FEATURE_NOT_INSTALLED', message: 'This academic service is not available yet.' } }, 503);
  }
  const profileRoute = isSmpImportPath(path) || path === '/api/profile' || path === '/api/profile/options' || path === '/api/academic-records' || /^\/api\/academic-records\/[^/]+$/.test(path);
  const offeringRoute = path === '/api/semester-offerings' || path === '/api/semester-offerings/advice' || path === '/api/subject-requests' || /^\/api\/subject-requests\/[1-9]\d{0,9}$/.test(path);
  const pathwayRoute = path === '/api/pathway/graph';
  const handler = profileRoute ? services.profile : offeringRoute ? services.offerings : pathwayRoute ? services.pathway : undefined;
  if (profileRoute || offeringRoute || pathwayRoute) {
    if (handler) {
      const response = await handler(request);
      if (response) return response;
      return authJson({ error: { code: 'FEATURE_ROUTE_UNAVAILABLE', message: 'This academic service is temporarily unavailable.' } }, 503);
    }
    // Check real identity/role even when an owner's code has not been pasted in.
    await authorize(request, services.auth, { roles: ['STUDENT'] });
    return authJson({ error: { code: 'FEATURE_NOT_INSTALLED', message: 'This academic service is not available yet.' } }, 503);
  }
  return authJson({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }, 404);
}
