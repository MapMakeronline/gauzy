# @gauzy/plugin-integration-hubstaff

This library was generated with [Nx](https://nx.dev).

## Overview

The Integration Hubstaff plugin is a Gauzy plugin that provides a user-friendly interface for integrating Hubstaff with the Gauzy platform.

## Features

- **Integration Hubstaff**: Provides a user-friendly interface for integrating Hubstaff with the Gauzy platform.

## GARD: update instead of a full sync, and the pace of the requests

- `HUBSTAFF_SYNC_MODE` (`full`): what an auto-sync does when its call names no
  `mode` (`full` or `update`). `update` reads the time since the connection's
  last sync (`lastSyncedAt`, less 48 h for time added or edited late in
  Hubstaff), and the tasks only of the projects worked on in it and of the
  projects just created. A connection never synced is synced in full. The tasks
  of a project nobody worked on, and what was deleted in Hubstaff, are not
  updated: run a full sync from time to time (`mode: "full"`).
- An imported session that grew since its import (or that an update's range cut)
  extends its time log: it is no longer imported a second time over the first.
- `HUBSTAFF_MIN_SPACING_MS` (`4000`): the spacing of the requests while Hubstaff
  tells nothing of its rate limit. When its answers carry `X-Rate-Limit-Remaining`
  and `X-Rate-Limit-Reset`, the requests left are spread over the time until the
  reset, never closer than `HUBSTAFF_FLOOR_SPACING_MS` (`1000`). A 429 waits as
  long as its `Retry-After` asks.

## Building

Run `yarn nx build plugin-integration-hubstaff` to build the library.

## Running unit tests

Run `yarn nx test plugin-integration-hubstaff` to execute the unit tests via [Jest](https://jestjs.io).

## Publishing

After building your library with `yarn nx build plugin-integration-hubstaff`, go to the dist folder `dist/packages/plugins/integration-hubstaff` and run `npm publish`.

## Installation

Install the Integration Hubstaff plugin using your preferred package manager:

```bash
npm install @gauzy/plugin-integration-hubstaff
# or
yarn add @gauzy/plugin-integration-hubstaff
```
