import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { businessInputSchema, businessUpdateSchema } from '@org/shared';
import type { AppContext } from '../../context';
import { requirePrincipal } from '../../http';
import { parse } from '../../lib/validate';
import { createBusiness, deleteBusiness, listBusinesses, updateBusiness } from './business-service';

const params = z.object({ id: z.uuid() });

export function businessRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/businesses', async (req) => listBusinesses(ctx, requirePrincipal(req)));
  app.post('/api/businesses', async (req, reply) => {
    const created = await createBusiness(ctx, requirePrincipal(req), parse(businessInputSchema, req.body ?? {}));
    return reply.code(201).send(created);
  });
  app.patch('/api/businesses/:id', async (req) =>
    updateBusiness(ctx, requirePrincipal(req), parse(params, req.params).id, parse(businessUpdateSchema, req.body ?? {})),
  );
  app.delete('/api/businesses/:id', async (req, reply) => {
    await deleteBusiness(ctx, requirePrincipal(req), parse(params, req.params).id);
    return reply.code(204).send();
  });
}
