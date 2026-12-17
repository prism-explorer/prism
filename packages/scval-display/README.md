# @prism/scval-display

ScVal display helpers shared by the frontend (`frontend/src/lib/xdr/display.ts`)
and the indexer (`indexer/src/decode.ts`), so one value renders one string in
both.

The consumers install this package from `../packages/scval-display` with
`install-links=true` (see each app's `.npmrc`), which copies it into their
`node_modules` instead of symlinking it. On a fresh clone, the `prepare`
script in this package builds `dist/` automatically during that install.
After changing this package, or if the consumer was installed with
`--ignore-scripts`, rebuild and refresh the copies manually:

```sh
npm ci && npm run build && npm test   # here
npm install                           # then in frontend/ and/or indexer/, to refresh the copy
```
