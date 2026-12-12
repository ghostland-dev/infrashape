# Security

InfraShape runs entirely in the browser. Files you open are parsed locally and stored in `localStorage`. The published demo does not upload your workspace.

The sign-in screen uses public demo accounts. Those passwords are not secrets. Do not reuse them anywhere else.

If you find a parser bug that could mislead someone about a security finding, or a way the demo page leaks a local file, open a [security advisory](https://github.com/ghostland-dev/infrashape/security/advisories/new) or a private issue with a minimal example. Please remove real credentials from samples before you send them.
