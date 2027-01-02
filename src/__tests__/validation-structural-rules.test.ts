/**
 * WBF-04: structural validation of rule definitions (Platform Owner decision).
 *
 * Malformed rule definitions fail closed with WBF.VALIDATION.INVALID_RULE as
 * error severity, and never pass silently. Valid range and format rules keep
 * their current behaviour. Missing-value semantics for range and format are
 * intentionally not asserted as decided here (ADR-0007 keeps them open); the
 * "unchanged" tests only confirm that current behaviour is preserved.
 */
import { ValidationFramework } from '../runtime/ValidationFramework';
import { BusinessFunctionRuntime, AuthorizationDecisions } from '../runtime';
import { ValidationRegistry } from '../registries';
import { BusinessFunctionDefinition, ValidationDefinition } from '../definitions';

function frameworkWithRules(rules: Record<string, unknown>): ValidationFramework {
  const registry = new ValidationRegistry();
  registry.register(
    new ValidationDefinition({
      id: 'v1',
      name: 'v1',
      displayName: 'v1',
      description: 'v1',
      moduleId: 'MOD',
      scope: 'Employee',
      rules,
    })
  );
  return new ValidationFramework(registry);
}

describe('WBF-04: null and non-object rule entries fail closed', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['zero', 0],
    ['string', 'required'],
  ])('a %s rule entry produces INVALID_RULE', async (_label, entry) => {
    const fw = frameworkWithRules({ r1: entry });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe("Rule 'r1' is not a valid rule definition");
    expect(issues[0].validationId).toBe('v1');
  });

  it('a malformed entry does not hide a valid rule in the same validation', async () => {
    const fw = frameworkWithRules({
      r0: null,
      r1: { type: 'required', field: 'name' },
    });

    const issues = await fw.evaluate({ name: '' }, 'Employee');

    expect(issues.map((i) => i.code).sort()).toEqual(
      [ValidationFramework.CODE_INVALID_RULE, ValidationFramework.CODE_REQUIRED].sort()
    );
  });
});

describe('WBF-04: range rules without a valid field fail closed', () => {
  it.each([
    ['absent', {}],
    ['empty string', { field: '' }],
    ['blank string', { field: '   ' }],
    ['non-string', { field: 42 }],
  ])('a range rule with a %s field produces INVALID_RULE', async (_label, extra) => {
    const fw = frameworkWithRules({ r1: { type: 'range', min: 1, max: 30, ...extra } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].message).toBe("Rule 'r1' of type 'range' has no valid field");
    expect(issues[0].context).toMatchObject({ ruleId: 'r1', ruleType: 'range' });
  });

  it('a malformed range rule cannot downgrade to a warning', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', min: 1, severity: 'warning' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });

  it('a valid range rule with a missing value still produces no issue (current behaviour, not decided here)', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 30 } });

    await expect(fw.evaluate({}, 'Employee')).resolves.toEqual([]);
  });
});

describe('WBF-04: format rules without a valid field or pattern fail closed', () => {
  it.each([
    ['absent field', { pattern: '^A$' }, undefined],
    ['empty field', { field: '', pattern: '^A$' }, undefined],
    ['absent pattern', { field: 'code' }, "Rule 'r1' of type 'format' has no valid pattern"],
    ['empty pattern', { field: 'code', pattern: '' }, "Rule 'r1' of type 'format' has no valid pattern"],
    ['non-string pattern', { field: 'code', pattern: 5 }, "Rule 'r1' of type 'format' has no valid pattern"],
    ['uncompilable pattern', { field: 'code', pattern: '([' }, "Rule 'r1' of type 'format' has no valid pattern"],
  ])('a format rule with %s produces INVALID_RULE', async (_label, extra, message) => {
    const fw = frameworkWithRules({ r1: { type: 'format', ...extra } });

    const issues = await fw.evaluate({ code: 'A' }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe(message ?? "Rule 'r1' of type 'format' has no valid field");
    expect(issues[0].context).toMatchObject({ ruleId: 'r1', ruleType: 'format' });
  });

  it('an uncompilable pattern is reported even when the value is missing (structural check is data-independent)', async () => {
    const fw = frameworkWithRules({ r1: { type: 'format', field: 'code', pattern: '([' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
  });

  it('a valid format rule with a missing value still produces no issue (current behaviour, not decided here)', async () => {
    const fw = frameworkWithRules({ r1: { type: 'format', field: 'code', pattern: '^A$' } });

    await expect(fw.evaluate({}, 'Employee')).resolves.toEqual([]);
  });
});

describe('WBF-04: valid and unsupported rules keep their existing behaviour', () => {
  it('a valid range violation is still reported as a range issue', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 30 } });

    const issues = await fw.evaluate({ days: 99 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBeUndefined();
    expect(issues[0].message).toBe("Rule 'r1' failed");
  });

  it('a valid format mismatch is still reported as a format issue', async () => {
    const fw = frameworkWithRules({ r1: { type: 'format', field: 'code', pattern: '^A$' } });

    const issues = await fw.evaluate({ code: 'B' }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBeUndefined();
  });

  it('an unrecognized rule type still fails closed with UNKNOWN_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'no-such-rule', field: 'name' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_UNKNOWN_RULE);
  });

  it('a custom rule without an application implementation still fails closed with UNKNOWN_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'custom', field: 'name' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_UNKNOWN_RULE);
  });

  it('a required rule without a field still produces INVALID_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'required' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
  });
});

describe('WBF-04: range rules without a valid bound fail closed', () => {
  it.each([
    ['neither min nor max', {}],
    ['min as a string', { min: 'abc' }],
    ['max as a string', { max: 'zzz' }],
    ['min as null', { min: null }],
    ['max as an object', { max: {} }],
    ['min as a boolean', { min: true }],
    ['min as NaN', { min: NaN }],
    ['max as NaN', { max: NaN }],
  ])('a range rule with %s produces INVALID_RULE', async (_label, bounds) => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', ...bounds } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe("Rule 'r1' of type 'range' has no valid bounds");
    expect(issues[0].context).toMatchObject({ ruleId: 'r1', ruleType: 'range', field: 'days' });
  });

  it('an invalid bound is reported even when the request value is missing (structural check is data-independent)', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 'abc' } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
  });

  it('a malformed bound cannot be downgraded to a warning', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 'abc', severity: 'warning' } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });

  it('a valid min-only range rule still reports a violation with its own code path, not INVALID_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 10 } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).not.toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });

  it('a valid max-only range rule passes a value inside the bound', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', max: 30 } });

    await expect(fw.evaluate({ days: 5 }, 'Employee')).resolves.toEqual([]);
  });

  it.each([
    ['positive Infinity as min', { min: Infinity }],
    ['negative Infinity as min', { min: -Infinity }],
    ['positive Infinity as max', { max: Infinity }],
    ['negative Infinity as max', { max: -Infinity }],
    ['Infinity on both sides', { min: -Infinity, max: Infinity }],
  ])('a range rule with %s produces INVALID_RULE (D1)', async (_label, bounds) => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', ...bounds } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe("Rule 'r1' of type 'range' has no valid bounds");
  });

  it('a range rule with one finite bound and the other omitted is accepted (D1)', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 3 } });

    await expect(fw.evaluate({ days: 5 }, 'Employee')).resolves.toEqual([]);
  });

  it('an Infinity bound that is JSON round-tripped becomes null and is rejected as INVALID_RULE (D1)', async () => {
    const original = { type: 'range', field: 'days', min: Infinity };
    const roundTripped = JSON.parse(JSON.stringify(original));
    const fw = frameworkWithRules({ r1: roundTripped });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(roundTripped.min).toBeNull();
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
  });
});

describe('WBF-04 (D2): contradictory range bounds fail closed', () => {
  it('min greater than max produces an error-level INVALID_RULE issue', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 10, max: 1 } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe(
      "Rule 'r1' of type 'range' has contradictory bounds (min is greater than max)"
    );
    expect(issues[0].context).toMatchObject({ ruleId: 'r1', ruleType: 'range', field: 'days' });
  });

  it('contradictory bounds cannot be downgraded to a warning by the declared severity', async () => {
    const fw = frameworkWithRules({
      r1: { type: 'range', field: 'days', min: 10, max: 1, severity: 'warning' },
    });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });

  it('contradictory bounds are reported even when the request value is missing', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 10, max: 1 } });

    const issues = await fw.evaluate({}, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
  });

  it('equal bounds are valid: a value equal to both bounds passes', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 5, max: 5 } });

    await expect(fw.evaluate({ days: 5 }, 'Employee')).resolves.toEqual([]);
  });

  it('equal bounds are valid: a value outside them is a range violation, not INVALID_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 5, max: 5 } });

    const issues = await fw.evaluate({ days: 6 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).not.toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });
});

describe('WBF-04: a malformed range rule blocks business function execution', () => {
  it('returns business_rule_failure and does not run the business logic', async () => {
    const registry = new ValidationRegistry();
    registry.register(
      new ValidationDefinition({
        id: 'v-bf',
        name: 'v-bf',
        displayName: 'v-bf',
        description: 'malformed range guard',
        moduleId: 'MOD',
        scope: 'MOD',
        rules: { r1: { type: 'range', field: 'days' } },
      })
    );
    const definition = new BusinessFunctionDefinition({
      id: 'T.RANGE.CHECK.RUN',
      name: 'T.RANGE.CHECK.RUN',
      displayName: 'T.RANGE.CHECK.RUN',
      description: 'range guard',
      moduleId: 'MOD',
      domain: 'RANGE',
      capability: 'CHECK',
    });
    const runtime = new BusinessFunctionRuntime(
      definition,
      new ValidationFramework(registry),
      undefined,
      () => AuthorizationDecisions.allow('test')
    );
    runtime.setErrorReporter(() => undefined);
    let executed = false;
    runtime.registerHandler(async () => {
      executed = true;
      return { ok: true };
    });

    const result = await runtime.execute({ days: 5 }, 'user-1');

    expect(result.status).toBe('business_rule_failure');
    expect(executed).toBe(false);
  });
});

describe('WBF-04 corrections: malformed format rule severity', () => {
  it.each([
    ['absent field', { type: 'format', pattern: '^A$', severity: 'warning' }],
    ['empty pattern', { type: 'format', field: 'code', pattern: '', severity: 'warning' }],
    ['uncompilable pattern', { type: 'format', field: 'code', pattern: '([', severity: 'warning' }],
  ])('a malformed format rule with severity warning (%s) is an error INVALID_RULE', async (_label, rule) => {
    const fw = frameworkWithRules({ r1: rule });

    const issues = await fw.evaluate({ code: 'A' }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
  });
});

describe('WBF-04 corrections: inclusive and two-sided range bounds', () => {
  it('a value equal to the inclusive minimum is valid when min is less than max', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 3 } });

    await expect(fw.evaluate({ days: 1 }, 'Employee')).resolves.toEqual([]);
  });

  it('a value equal to the inclusive maximum is valid when min is less than max', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 3 } });

    await expect(fw.evaluate({ days: 3 }, 'Employee')).resolves.toEqual([]);
  });

  it('a value strictly between two finite bounds is valid', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 3 } });

    await expect(fw.evaluate({ days: 2 }, 'Employee')).resolves.toEqual([]);
  });

  it('a value just outside the inclusive bounds is still a range violation, not INVALID_RULE', async () => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', min: 1, max: 3 } });

    const issues = await fw.evaluate({ days: 3.5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).not.toBe(ValidationFramework.CODE_INVALID_RULE);
  });
});

describe('WBF-04 corrections: date and string range bounds are rejected as rule structure (D3)', () => {
  it.each([
    ['date object minimum', { min: new Date(0) }],
    ['date object maximum', { max: new Date('2030-01-01T00:00:00Z') }],
    ['ISO date string minimum', { min: '2026-01-01' }],
    ['ISO date string maximum', { max: '2026-12-31' }],
    ['numeric string minimum', { min: '1' }],
    ['numeric string maximum', { max: '9' }],
  ])('%s produces INVALID_RULE and does not pass silently', async (_label, bounds) => {
    const fw = frameworkWithRules({ r1: { type: 'range', field: 'days', ...bounds } });

    const issues = await fw.evaluate({ days: 5 }, 'Employee');

    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe(ValidationFramework.CODE_INVALID_RULE);
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toBe("Rule 'r1' of type 'range' has no valid bounds");
  });
});
