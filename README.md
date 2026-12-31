# Covered

When someone can’t come in, Covered repairs the rota, says why, and lists who to call. This is my entry for the **AWS Amplify Your Ideas** competition.

It's a [Next.js](https://nextjs.org) app deployed with AWS Amplify.

## Running locally

You need Docker running and the AWS CLI.

```bash
npm install
aws amplifygen3 local run
```

Then open the address it prints. Emails arrive at [http://localhost:8025](http://localhost:8025). More in [docs/deploying.md](docs/deploying.md).

To see only the home page and demo, `npm run dev` is enough.

## License

[MIT](LICENSE)
