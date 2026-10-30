/*
 * One meaning per rule (user, 22 Oct 2026: the Rule Matrix). A controller that
 * will not switch the lamp on is R17 -- Node Fault, Critical -- and R08 is only
 * ever the lamp or driver. R18 (control stuck ON) is the controller's too, by
 * its own rule.
 *
 * The rule engine has graded a controller holding the lamp off as R17 since
 * 22 Oct. The engine before it filed that as R08, so past nights' records
 * still say R08, with the controller's ON/DIM/OFF outputs from the reading
 * told ON behind them (`node_outputs`). ON clear with DIM or OFF set: the node
 * never switched the lamp (lit 0-15% of the time on 12-13 Oct against 99.8%
 * with ON set). Those records are shown as the R17 they are -- its id, name
 * and severity -- never as "R08, the node's". All three clear means the node
 * does not report them, and stays the lamp's. Live points carry no outputs:
 * they show the engine's rule as it is.
 */

export const isControllerHoldingLampOff = (nodeOutputs) => {
  const parts = String(nodeOutputs || '')
    .split('/')
    .map((part) => Number(part));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return false;
  const [on, dim, off] = parts;
  return on === 0 && (dim === 1 || off === 1);
};

/*
 * The rule a record is shown under when it differs from the one stored: 'R17'
 * for a past R08 whose controller held the lamp off, else null. `ruleId` is
 * the rule the caller is presenting; without one, the record's active rule.
 */
export const getControllerFaultRuleId = (record = {}, ruleId = undefined) => {
  const id = String(ruleId || record?.active_rule_id || '')
    .trim()
    .toUpperCase();
  return id === 'R08' && isControllerHoldingLampOff(record?.node_outputs) ? 'R17' : null;
};

// The controller's rules by their own meaning (Rule Matrix: Node Fault / Node
// Degraded). A cached record from before 22 Oct can still carry R18 under the
// lantern-fault status the API gave it then; the rule decides, not the token.
const CONTROLLER_RULE_IDS = new Set(['R16', 'R17', 'R18', 'R20', 'R21', 'R22']);

// The controller rule a fault record is the node's for: R17 for a past R08
// whose controller held the lamp off, the rule itself for a controller rule,
// else null.
export const controllerRuleOf = (record = {}, ruleId = undefined) => {
  const id = String(ruleId || record?.active_rule_id || '')
    .trim()
    .toUpperCase();
  return getControllerFaultRuleId(record, id) || (CONTROLLER_RULE_IDS.has(id) ? id : null);
};

// The rule to show for a record: its stored rule, or the R17 it really is.
export const shownRuleId = (record = {}, ruleId = undefined) => {
  const id = String(ruleId || record?.active_rule_id || '')
    .trim()
    .toUpperCase();
  return getControllerFaultRuleId(record, id) || id || null;
};

// R17's words (problemNames.js, streetlightRulePresentation.js).
export const CONTROLLER_HELD_OFF_RULE_LABEL = 'Controller not switching on';
export const CONTROLLER_HELD_OFF_PROBLEM_NAME = "Controller won't switch lamp on";
