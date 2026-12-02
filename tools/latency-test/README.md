# Region latency test (ADR-009, M12 decision 5)

`index.html` is a self-contained page: no external scripts, under 50 kB, made for a 5-inch phone on 3G. It times round trips from the phone to three AWS regions, through public endpoints that need no AWS account:

- af-south-1 (Cape Town)
- eu-west-1 (Ireland)
- eu-west-2 (London)

## Running it

1. Host `index.html` anywhere that serves HTTPS, or send the file itself.
2. Testers in Accra and Kumasi open it on MTN, Telecel and AT mobile data, and on broadband. They do this over three days, evenings included.
3. Each tester picks their city and network, presses **Start**, and sends the result with **Send on WhatsApp**.

## What it measures

The test runs ten rounds, and each round visits every region once, in a fresh random order.

- **Warm sample:** one request to DynamoDB's public `/ping` (`https://dynamodb.<region>.amazonaws.com/ping`). The connection is already open from a warm-up request, so this is one network round trip.
- **Cold sample:** one request to a new, made-up S3 host name in the region (`https://<random>.s3.<region>.amazonaws.com/`). Each one costs a fresh DNS lookup, a new connection and a TLS handshake: what a first visit pays.

Results are the median and p90 per region, cold and warm apart. They are nearest-rank values, so each is a time that was actually measured.

The result text ends with a `#LT1;…` line, which carries no name.

## Applying ADR-009's rule

Paste every WhatsApp result into one file, then run:

```bash
node tools/latency-test/decide.mjs results.txt
```

`decide.mjs` works like this:

1. It takes each mobile run's warm median per region, using MTN, Telecel and AT runs only.
2. It takes the median of those across all runs.
3. It applies ADR-009:
   - **af-south-1** if its mobile median is at least **30 ms lower** than the best EU region's, _and_ every service we need runs there;
   - otherwise **the faster of eu-west-1 and eu-west-2**;
   - with no mobile results, **eu-west-1** (ADR-009's default).

Warm samples decide, because they are the round trip every request pays. Cold samples show what the TLS handshake adds on a first visit, and are reported alongside.

**Services check (af-south-1 only).** Add `--af-south-services-confirmed` only after a person confirms each of these in the AWS console, for the account:

- RDS for PostgreSQL 17 or 18
- S3 with Object Lock
- KMS (multi-Region keys)
- Secrets Manager
- ECS on Fargate with arm64
- an SNS SMS route to Ghana
- the email provider

Record the runs and the decision in ADR-009.

## Tests

`pnpm --filter @rent/latency-test test`:

- the statistics, in `stats.test.js`;
- the page, in `page.test.js`: its size, no external resources, and that it carries exactly the tested statistics code between the `stats:begin` and `stats:end` markers. After changing `stats.js`, copy that block into `index.html` without the `export` keywords.
