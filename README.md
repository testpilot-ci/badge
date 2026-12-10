# Testpilot badge

[![Testpilot](https://badge.testpilot.ci/testpilot-ci/testpilot/test.yml)](https://testpilot.ci)

Put the badge on a public GitHub repository you test with [Testpilot](https://testpilot.ci).

```
[![Testpilot](https://badge.testpilot.ci/OWNER/REPO/test.yml)](https://testpilot.ci)
```

Use the name of your workflow file in place of `test.yml`. The dot is green when its last run passed, red when it failed, and yellow when there is no result.

## Develop

The badge is one function with nothing to install, hosted on Netlify.

```sh
node --test
```

## License

[Apache 2.0](LICENSE)
