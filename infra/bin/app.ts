/**
 * The CDK app: both environments' stacks (ADR-015). Synth makes no AWS calls and needs no
 * credentials. The deploy workflow passes `-c imageTag=<commit>` and `-c requireRealValues=true`;
 * without them, synth uses a placeholder tag and accepts the M12b placeholders in config.
 */
import { environments, placeholdersIn } from '../config';
import { addEnvironment, addNagChecks, newApp } from '../lib/app';

const PLACEHOLDER_TAG = 'unreleased';

const app = newApp();
const imageTag = String(app.node.tryGetContext('imageTag') ?? PLACEHOLDER_TAG);
const requireRealValues = String(app.node.tryGetContext('requireRealValues') ?? 'false') === 'true';
const only = app.node.tryGetContext('environment') as string | undefined;

for (const config of environments) {
  if (only && only !== config.name) continue;
  if (requireRealValues) {
    const left = placeholdersIn(config);
    if (left.length > 0 || imageTag === PLACEHOLDER_TAG)
      throw new Error(
        `${config.name} still has placeholders (${[...left, ...(imageTag === PLACEHOLDER_TAG ? ['imageTag'] : [])].join(', ')}); see docs/runbooks/aws-setup.md`,
      );
  }
  addEnvironment(app, config, imageTag);
}
addNagChecks(app);
app.synth();
