# @teqfw/web

<img src="skills/teqfw-web/assets/teqfw.png" alt="TeqFW" width="64">

[![npm version](https://img.shields.io/npm/v/@teqfw/web)](https://www.npmjs.com/package/@teqfw/web)
[![License](https://img.shields.io/npm/l/@teqfw/web)](LICENSE)
[![Agent Skill](https://img.shields.io/badge/Agent%20Skill-included-blue)](skills/teqfw-web/SKILL.md)

> **Human-governed. Agent-built. Agent-ready.**

`@teqfw/web` provides composable Node.js web request processing for TeqFW
applications. It combines a built-in server with an ordered handler pipeline,
while the application controls runtime assembly.

## Why use it

Independent packages can contribute handlers to a predictable `INIT → PROCESS →
FINALIZE` lifecycle, allowing applications to compose request processing from modules. The package supports HTTP, cleartext HTTP/2 and secure
HTTP/2 with HTTP/1.1 fallback, as well as optional static-file delivery.

## Getting started

Requires Node.js 20 or newer. Install the package in a host application and
start its server using the included CLI command. Install CLI directly so its
`teq` executable is available to the host:

```sh
npm install @teqfw/cli @teqfw/web
npm exec -- teq web:start
```

In another terminal, run `curl -i http://127.0.0.1:3000/`. With no application
handlers registered, the response is `404 Not Found`. Stop the server with
Ctrl-C. The default address is `127.0.0.1:3000`; applications register their
handlers before startup. The skill's [quick start](skills/teqfw-web/references/quick-start.md)
shows how to compose a handler that returns a response.

Hosts can also enable structured HTTP access logging and configure client IP
handling; see [server configuration](skills/teqfw-web/references/server.md#http-access-logging).

## Agent Skill

The package includes the version-matched [teqfw-web skill](skills/teqfw-web/SKILL.md),
covering handlers, transport, configuration, static files, and lifecycle. A host
can mount the installed skill in its own catalog:

```sh
mkdir -p .agents/skills
ln -s ../../node_modules/@teqfw/web/skills/teqfw-web .agents/skills/teqfw-web
```

A globally installed skill is another option. Installing the npm package does
not automatically activate the skill; the local mount tracks the installed version.

## Scope and limitations

Web orchestrates requests; routing, business logic, persistence and authentication
remain application concerns. The built-in server starts once and supports bounded
shutdown. A completed PROCESS handler must also manage its response; completion
does not close it. The host chooses and registers handlers before server startup.

## Part of Tequila Framework

Tequila Framework (TeqFW) is an open-source JavaScript platform for building and
evolving modular web applications with AI coding agents under human direction.
Alex Gusev created and governs the platform; Codex agents write and maintain its
code under his direction. Package Agent Skills give coding agents version-matched
guidance; deployed applications do not require an agent to run.

[TeqFW website](https://teqfw.com/) · [TeqFW packages](https://github.com/teqfw) ·
[ADSM](https://leanpub.com/adsm-en) ·
[Platform Agent Skill on npm](https://www.npmjs.com/package/@flancer32/skill-teqfw-platform) ·
[Alex Gusev](https://wiredgeese.com/) · [GitHub](https://github.com/flancer64)

## License

[Apache License 2.0](LICENSE).
