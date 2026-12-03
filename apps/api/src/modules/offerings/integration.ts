import { neon } from '@neondatabase/serverless';
import { authErrorResponse, authJson, createAuthDependencies } from '../auth';
import type { AuthBindings, ProfileReader } from '../auth';
import type { OfferingDependencies } from './contracts';
import { createOfferingContextReader } from './context';
import { createNeonOfferingRepository } from './neon';
import { handleOfferingRequest, OFFERINGS_ADVICE_PATH } from './routes';
import { isSubjectRequestsPath } from './subject-requests-routes';
import { createSubjectRequestsRepository } from './subject-requests-repository';
import { createOpenRouterOfferingsWriter } from './ai-advice';
import { createPlanningRepository } from '../planning/repository';
import { neonDatabase } from '../p001-sprint2/repository';

export interface OfferingServices {
  /** Required real P001 reader. Missing service denies access; never use demo setup state. */
  profiles: ProfileReader;
  /** An approved shared reader can override the narrow read-only SQL adapter. */
  contextFor?: OfferingDependencies['contextFor'];
}

/** Mount in the existing Worker; this factory does not scaffold a router or auth service. */
export function createOfferingHandler(env: AuthBindings, services: OfferingServices) {
  return async (request: Request): Promise<Response | null> => {
    const path = new URL(request.url).pathname;
    if (path !== '/api/semester-offerings' && path !== OFFERINGS_ADVICE_PATH && !isSubjectRequestsPath(path)) return null;
    if (!services?.profiles) return authJson({ error: { code: 'PROFILE_UNAVAILABLE', message: 'Academic profile integration is unavailable. Please retry later.' } }, 503);
    try {
      const sql = neon(env.DATABASE_URL);
      const query = async (text: string, parameters: unknown[]) => await sql.query(text, parameters) as Record<string, unknown>[];
      return await handleOfferingRequest(request, {
        auth: createAuthDependencies(env, services.profiles),
        contextFor: services.contextFor ?? createOfferingContextReader(async (text, parameters) =>
          await sql.query(text, parameters) as Record<string, unknown>[]),
        repository: createNeonOfferingRepository(env.DATABASE_URL),
        planning: createPlanningRepository(neonDatabase(env.DATABASE_URL)),
        adviceWriter: createOpenRouterOfferingsWriter({ apiKey: env.OPENROUTER_API_KEY, models: env.AI_ADVICE_MODELS }),
        requests: createSubjectRequestsRepository(query),
      });
    } catch (error) { return authErrorResponse(error); }
  };
}
