/**
 * An authorizer that throws or rejects must never permit protected execution
 * (WBF-12B, decision D6 / ADR-0010). Only an explicit allow decision lets the
 * business logic run.
 */
import { BusinessFunctionRuntime, Authorizer } from '../runtime';
import { BusinessFunctionDefinition } from '../definitions';

function makeRuntime(authorizer: Authorizer) {
  const definition = new BusinessFunctionDefinition({
    id: 'T.AUTH.CHECK.RUN',
    name: 'T.AUTH.CHECK.RUN',
    displayName: 'T.AUTH.CHECK.RUN',
    description: 'authorizer error test',
    moduleId: 'T',
    domain: 'AUTH',
    capability: 'CHECK',
    authorizationRequirements: { permissions: ['check:run'] },
  });
  const runtime = new BusinessFunctionRuntime(definition, undefined, undefined, authorizer);
  runtime.setErrorReporter(() => undefined);
  const state = { executed: false };
  runtime.registerHandler(async () => {
    state.executed = true;
    return { ok: true };
  });
  return { runtime, state };
}

describe('authorizer errors cannot permit protected execution (D6)', () => {
  test('a synchronous throw from the authorizer is not a success and runs no logic', async () => {
    const { runtime, state } = makeRuntime(() => {
      throw new Error('policy service unavailable');
    });

    const result = await runtime.execute({}, 'user-1');

    expect(result.status).toBe('execution_failure');
    expect(state.executed).toBe(false);
  });

  test('a rejected promise from the authorizer is not a success and runs no logic', async () => {
    const { runtime, state } = makeRuntime((async () => {
      throw new Error('policy service timeout');
    }) as unknown as Authorizer);

    const result = await runtime.execute({}, 'user-1');

    expect(result.status).toBe('execution_failure');
    expect(state.executed).toBe(false);
  });
});