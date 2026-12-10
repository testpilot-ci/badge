# Testpilot badge and app

[![Testpilot](https://badge.testpilot.ci/testpilot-ci/testpilot/test.yml)](https://testpilot.ci)

Put the badge on a public GitHub repository you test with [Testpilot](https://testpilot.ci).

```
[![Testpilot](https://badge.testpilot.ci/OWNER/REPO/test.yml)](https://testpilot.ci)
```

Use the name of your workflow file in place of `test.yml`. Only jobs that ran on Testpilot count.

| Dot | Meaning |
|---|---|
| Green | They passed |
| Yellow | They are running |
| Red | One failed |
| Gray | None ran on Testpilot |

## The app

The [Testpilot CI app](https://github.com/apps/testpilot-ci) adds a Testpilot row to the checks of your commits and pull requests. It runs from this repository too.

## Develop

There is nothing to install but Node 24.

```sh
node --test
GITHUB_APP=id:secret node server.js
```

## License

[Apache 2.0](LICENSE)
