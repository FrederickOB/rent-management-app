/**
 * Prints an environment's deploy settings as KEY=value lines, from infra/config, for the deploy
 * workflow (`>> "$GITHUB_ENV"`), so account, regions, names and hostnames live in one place:
 *
 *   pnpm --silent --filter @rent/infra describe staging
 */
import { environments } from '../config';
import {
  BUILT_IMAGES,
  MIRRORED_IMAGES,
  mirroredReference,
  repositoryName,
} from '../lib/app-contract';
import {
  bucketName,
  clusterName,
  deployRoleName,
  releasedTagParameter,
  stackNames,
} from '../lib/names';

const name = process.argv[2];
const config = environments.find((e) => e.name === name);
if (!config) {
  console.error(`usage: describe.ts <${environments.map((e) => e.name).join('|')}>`);
  process.exit(2);
}
const stacks = stackNames(config);
const fakes = config.localStackServices !== null;
const values: Record<string, string> = {
  RENT_ENV: config.name,
  AWS_ACCOUNT_ID: config.account,
  AWS_REGION: config.region,
  AWS_BACKUP_REGION: config.backupRegion,
  DEPLOY_ROLE_ARN: `arn:aws:iam::${config.account}:role/${deployRoleName(config)}`,
  DIFF_ROLE_ARN: `arn:aws:iam::${config.account}:role/rent-${config.name}-diff`,
  ECR_REGISTRY: `${config.account}.dkr.ecr.${config.region}.amazonaws.com`,
  // Our images: every one in staging, no fake providers in production.
  BUILT_IMAGES: BUILT_IMAGES.filter((image) => fakes || image !== 'fake-providers')
    .map((image) => `${image}=${repositoryName(image)}`)
    .join(' '),
  MIRRORED_IMAGES: (Object.keys(MIRRORED_IMAGES) as (keyof typeof MIRRORED_IMAGES)[])
    .filter((image) => fakes || image !== 'mailpit')
    .map((image) => `${mirroredReference(image)}=${repositoryName(image)}`)
    .join(' '),
  CLUSTER: clusterName(config),
  STACKS_BEFORE_RELEASE: [
    stacks.dns,
    stacks.backup,
    stacks.pipeline,
    stacks.data,
    stacks.recovery,
    stacks.edge,
  ].join(' '),
  STACK_CLUSTER: stacks.cluster,
  STACK_APP: stacks.app,
  STACK_EDGE: stacks.edge,
  RELEASED_TAG_PARAMETER: releasedTagParameter(config),
  API_HOST: config.hostnames.api,
  WEB_HOST: config.hostnames.web,
  LINKS_HOST: config.hostnames.links,
  TENANT_HOST: config.hostnames.tenant,
  TENANT_BUCKET: bucketName(config, 'tenant-web', 'us-east-1'),
  HAS_FAKES: String(fakes),
};
for (const [key, value] of Object.entries(values)) console.log(`${key}=${value}`);
