# Kasada / disasm.dev 公开文档全文归档

- 抓取日期:2026-12-09( Asia/Kuala_Lumpur )
- 来源:disasm.dev 官方 Kasada 文档与产品页(公开,无需登录)
- 用途:Kasada iframe/postMessage 挑战流程与 /tl 载荷、x-kpsdk-cd 工作量证明的外部参照;消化笔记见 notes/kasada-429-flow.md
- 原文 URL:
  - https://docs.disasm.dev/kasada/overview/
  - https://docs.disasm.dev/kasada/payload/
  - https://docs.disasm.dev/kasada/proof-of-work/
  - https://disasm.dev/kasada-bypass
- 注意:以下为外部商业 solver 服务文档,其 API(ksd.antibotapi.com)是付费服务,仅作机制参照;原文照存,未改写。

---

[1] Kasada overview | disasm.dev — docs.disasm.dev
https://docs.disasm.dev/kasada/overview/

Kasada overview | disasm.dev

# Kasada overview

Apply from the dashboard. During the beta the payload is billed and the proof of work is free.

Kasada protects a site with a script, `ips.js`. The browser runs it and posts the result to the sensor’s `/tl`, and accepting that post gives the session its tokens, the `x-kpsdk-*` headers. After that, every request to the site’s protected endpoints carries those tokens plus a fresh proof of work.

We build two things for you: the `/tl` payload from the script your session fetched, and the proof of work for each protected request. You make every request to the site yourself, from your own session and proxy. We never fetch the script or contact the site.

Base URL: `https://ksd.antibotapi.com`. Requests take about 200 ms the first time we see a script build and 10–20 ms after that. Chrome on Windows only.

## The flow

1. Request a protected page or API and get blocked (`403` or `429`).
2. `GET /mfc` on the sensor. Keep the `x-kpsdk-h` it returns.
3. `GET /fp`. Read the first `x-kpsdk-ct` and the `im` value from it.
4. `GET /ips.js` with those values. This is the script.
5. Send the script to `POST /tl` and get the headers and payload back. Billed.
6. `POST /tl` on the sensor with that payload. Keep the new `x-kpsdk-ct` and the `x-kpsdk-st` it returns.
7. Send `st`, `ct` and the API’s host to `POST /cd` for a proof of work. Free.
8. Make the protected request with `x-kpsdk-ct`, `x-kpsdk-h`, `x-kpsdk-v` and `x-kpsdk-cd`.

Steps 5 and 7 are the calls to us. Payload covers steps 1–6 and Proof of work covers 7–8.

Caution

The script belongs to the session that fetched it. Fetch it with the same cookies and proxy you will use for the rest of the flow, or the payload is refused.

## Which headers go where

| Header | Comes from | Send on the sensor’s `/tl` | Send on protected requests |
| --- | --- | --- | --- |
| `x-kpsdk-ct` | Our `/tl` response, then the sensor’s `/tl` response | Ours | The sensor’s (newer) |
| `x-kpsdk-dt` | Our `/tl` response | Yes | No |
| `x-kpsdk-im` | Our `/tl` response | Yes | No |
| `x-kpsdk-v` | Our `/tl` response | Yes | Yes |
| `x-kpsdk-h` | Your `/mfc` response | No | Yes |
| `x-kpsdk-cd` | Our `/cd` response | No | Yes, a new one each time |

Our `/tl` response also contains `x-kpsdk-r`, `x-kpsdk-dv` and `x-kpsdk-fc` as empty strings, and `x-kpsdk-h` as `01`. Do not send them; send `h` from your own `/mfc`. An empty header is not the same as no header, and the sensor can tell.

`x-kpsdk-ct` changes after the sensor accepts your payload. Use the one from the sensor’s `/tl` response for everything afterwards. Sending the old one is the most common reason a good payload still fails.

## Use a fresh script

A script solves for a few days after it was served. An old one fails with a `502`. If a site that was working starts returning `502`, fetch a new `ips.js` first.

## Approved hosts

We accept only hosts approved for your account; any other answers `403` and names the host. Approval is per host, not per site:

- `/tl` checks the host in `ips_link`, the host serving the script.
- `/cd` checks `domain`, the host of the protected API.

They are often different. Twitch serves the script from `k.twitchcdn.net` and its API is `gql.twitch.tv`, so solving Twitch needs both approved. Request hosts from the dashboard and list both when they differ.

## Billing

Each `200` from `POST /tl` is one solve. `POST /cd` is free and unmetered, and refused requests cost nothing.

[2] Payload | disasm.dev — docs.disasm.dev
https://docs.disasm.dev/kasada/payload/

Payload | disasm.dev

# Payload

`POST /tl` takes the `ips.js` your session fetched and returns the headers and body for your own post to the sensor’s `/tl`. Read the overview first.

1. Detect the block and find the sensor path.
2. Walk the handshake to build the `ips.js` link.
3. Fetch the script.
4. Get the payload from us (`POST /tl`).
5. Post the payload to the sensor.
6. Keep the new tokens.

## 1. Detect the block

A Kasada block is a `403` or `429` whose page loads a script from a path of two GUIDs:

< script src="/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/p.js"></ script>

Everything before `/p.js` is the sensor path. Call it `base`; the sensor endpoints hang off it. Some sites load this script on every page instead of only on blocks; the flow is the same.

## 2. Build the ips.js link

1. `GET base/mfc`. Keep the `x-kpsdk-h` response header for the protected requests later.
2. `GET base/fp?x-kpsdk-v=VERSION` as an iframe navigation. It answers `429`, which is normal here. Keep: 

- the `x-kpsdk-ct` response header
- the `im` value from the body, the characters after `KPSDK:MC:` up to the next `:`, `'` or `"`:

window.parent.postMessage('KPSDK:MC:AALVrtI5A_dxWNuz...G6I:D1gEBXBUXVxYQg:F142AkFRRE1F', '*');
3. Build the link: `base/ips.js?KP_UIDz=CT&x-kpsdk-v=VERSION&x-kpsdk-im=IM`.

`VERSION` is the SDK version the site uses, such as `j-1.2.657`. Read it from the site’s own `p.js` request; it changes.

## 3. Fetch the script

GET the link from step 2 with your session’s headers and Base64-encode the body exactly as served. Do not reformat it.

## 4. Get the payload from us

Terminal window

curl -X POST https://ksd.antibotapi.com/tl \

 -H " x-api-key: YOUR_API_KEY" \

 -H " Content-Type: application/json" \

 -d '{

 "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",

 "script": " ",

 "ips_link": "https://k.twitchcdn.net/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?KP_UIDz=...&x-kpsdk-v=j-1.2.657&x-kpsdk-im=...",

 "accept_language": "en-GB,en-US;q=0.9,en;q=0.8",

 "page_url": "https://www.twitch.tv/",

 "ip": "203.0.113.7"

 }'

| Field | What to send |
| --- | --- |
| `user_agent` | Your `User-Agent` header, byte for byte. |
| `script` | The script from step 3, Base64. |
| `ips_link` | The link from step 2, exactly as you fetched it. |
| `accept_language` | Your `Accept-Language` header, the whole list. |
| `page_url` | Optional. The page the sensor runs in, such as `https://www.twitch.tv/`. Send it. |
| `ip` | Optional. Your proxy’s exit IP; sets the payload’s timezone. Without it, `Europe/London`. |

The response:

{

 "headers": {

 "x-kpsdk-ct": " 2:AABbHF9lHkY0dHJhbnNwb3J0LXRva2Vu...tXlKQ",

 "x-kpsdk-dt": " 145ky37w12g5hqz0b8...",

 "x-kpsdk-v": " j-1.2.657",

 "x-kpsdk-r": "",

 "x-kpsdk-dv": "",

 "x-kpsdk-h": " 01",

 "x-kpsdk-fc": "",

 "x-kpsdk-im": " AALVrtI5A_dxWNuz...G6I"

 },

 "payload": " AAJCefs6KGHgAKpic3C7nFuW..."

}

Base64-decode `payload` and post the raw bytes. They start with `0x00 0x02`.

### The user agent

The payload describes Chrome on Windows, so `user_agent` must too, or you get a `400`:

- It starts with `Mozilla/5.0 (Windows NT`.
- It has a `Chrome/` version of 100 or higher, and `Safari/537.36`.
- It is not Edge, Opera, Vivaldi, Brave, Yandex or Samsung Internet, and not mobile.

Send a `sec-ch-ua` that matches the Chrome version in it. Chrome changes the order and the fake “Not A Brand” entry with every version, so generate it per version rather than copying one.

// SolvePayload returns the x-kpsdk-* headers and the decoded /tl body.

func SolvePayload(apiKey, ipsLink string, script [] byte, userAgent, acceptLanguage, pageURL, ip string) (map [string] string, [] byte, error) {

 body, _ := json. Marshal(map [string] string{

 " user_agent": userAgent, " script": base64. StdEncoding. EncodeToString(script), " ips_link": ipsLink,

 " accept_language": acceptLanguage, " page_url": pageURL, " ip": ip,

 })

 req, _ := http. NewRequest(" POST", " https://ksd.antibotapi.com/tl", bytes. NewReader(body))

 req. Header. Set(" x-api-key", apiKey)

 req. Header. Set(" Content-Type", " application/json")

 resp, err := http. DefaultClient. Do(req)

 if err != nil {

 return nil, nil, err

 }

 defer resp. Body. Close()

 if resp. StatusCode != http. StatusOK {

 b, _ := io. ReadAll(resp. Body)

 return nil, nil, fmt. Errorf(" tl: %d: %s", resp. StatusCode, b)

 }

 var solved struct {

 Headers map [string] string ` json:"headers"`

 Payload string ` json:"payload"`

 }

 if err := json. NewDecoder(resp. Body). Decode(& solved); err != nil {

 return nil, nil, err

 }

 payload, err := base64. StdEncoding. DecodeString(solved. Payload)

 return solved. Headers, payload, err

}

import base64

 

import requests

 

 

def solve_payload(api_key, ips_link, script: bytes, user_agent, accept_language, page_url="", ip=""):

 """ Return the x-kpsdk-* headers and the decoded /tl body."""

 r = requests. post(

 " https://ksd.antibotapi.com/tl",

 headers={" x-api-key": api_key},

 json={" user_agent": user_agent, " script": base64. b64encode(script). decode(), " ips_link": ips_link,

 " accept_language": accept_language, " page_url": page_url, " ip": ip},

 timeout= 30,

 )

 r. raise_for_status()

 solved = r. json()

 return solved[" headers"], base64. b64decode(solved [" payload"])

// Returns the x-kpsdk-* headers and the decoded /tl body.

async function solvePayload(apiKey, ipsLink, script, { userAgent, acceptLanguage, pageUrl = '', ip = '' }) {

 const res = await fetch(' https://ksd.antibotapi.com/tl', {

 method: ' POST',

 headers: { ' x-api-key': apiKey, ' Content-Type': ' application/json' },

 body: JSON. stringify({

 user_agent: userAgent, script: Buffer. from(script). toString(' base64'), ips_link: ipsLink,

 accept_language: acceptLanguage, page_url: pageUrl, ip,

 }),

 });

 if (! res. ok) throw new Error(` tl: ${ res. status}: ${ await res. text()}`);

 const solved = await res. json();

 return { headers: solved. headers, payload: Buffer. from(solved. payload, ' base64') };

}

## 5. Post the payload to the sensor

POST the decoded bytes to `base/tl` over HTTP/1.1 as `application/octet-stream`. Send `x-kpsdk-ct`, `x-kpsdk-dt`, `x-kpsdk-im` and `x-kpsdk-v` from our response, and none of the others. Chrome mixes the client hints in between them, and the `referer` is the `/fp` URL from step 2:

POST /149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/tl HTTP/ 1.1

Host: k.twitchcdn.net

connection: keep-alive

content-length: 5312

x-kpsdk-ct: 2:AABbHF9lHkY0dHJhbnNwb3J0LXRva2Vu...tXlKQ

sec-ch-ua-platform: "Windows"

x-kpsdk-dt: 145ky37w12g5hqz0b8...

sec-ch-ua: "Google Chrome";v="149", "Chromium";v="149", "Not)A;Brand";v="24"

x-kpsdk-im: AALVrtI5A_dxWNuz...G6I

sec-ch-ua-mobile: ?0

x-kpsdk-v: j-1.2.657

user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36

content-type: application/octet-stream

accept: */*

origin: https://k.twitchcdn.net

sec-fetch-site: same-origin

sec-fetch-mode: cors

sec-fetch-dest: empty

sec-fetch-storage-access: none

referer: https://k.twitchcdn.net/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/fp?x-kpsdk-v=j-1.2.657

accept-encoding: gzip, deflate, br, zstd

accept-language: en-GB,en-US;q=0.9,en;q=0.8

The sensor answers `{"reload":true}` when it accepts the payload. Whether the session works only shows when you use it on a protected request.

## 6. Keep the new tokens

The sensor’s `/tl` response has two headers you need next:

- `x-kpsdk-ct`: a new token. Use it from now on, not the one you sent.
- `x-kpsdk-st`: the sensor’s clock in milliseconds.

Take both to Proof of work.

## When it fails

| Status | Cause |
| --- | --- |
| `400` | Something in the request is wrong: the message says which field. |
| `401` | The API key is missing, wrong or out of balance, or its signature is wrong. |
| `403` | The host in `ips_link` is not approved for your account. |
| `502` | The script could not be solved. Almost always it is stale: walk the handshake again and send a freshly fetched `ips.js`. If a fresh script also fails, tell us. |

[3] Proof of work | disasm.dev — docs.disasm.dev
https://docs.disasm.dev/kasada/proof-of-work/

Proof of work | disasm.dev

# Proof of work

After the sensor accepts your payload, the site’s protected endpoints want a proof of work on every request, in the `x-kpsdk-cd` header. `POST /cd` makes one. It is free and unmetered.

## 1. Read `st` and `ct` from the sensor’s `/tl` response

- `x-kpsdk-st`: the sensor’s clock, in milliseconds. This is `st`.
- `x-kpsdk-ct`: the new token from that response. This is `ct`.

## 2. Get a proof of work from us

Terminal window

curl -X POST https://ksd.antibotapi.com/cd \

 -H " x-api-key: YOUR_API_KEY" \

 -H " Content-Type: application/json" \

 -d '{

 "st": 1785412800000,

 "ct": "2:AABbHF9lHkY0dHJhbnNwb3J0LXRva2Vu...tXlKQ",

 "domain": "gql.twitch.tv"

 }'

| Field | What to send |
| --- | --- |
| `st` | `x-kpsdk-st` from step 1. |
| `ct` | `x-kpsdk-ct` from step 1. |
| `domain` | The host of the request you are about to make. |
| `work_time` | Optional. When the work claims to have been done, in ms on the sensor’s clock. Defaults to `st`. |

The response holds the header value as a string:

{ "payload": "{\" workTime\":1785412800000,\" id\":\" 346301404f5e09223dd31225727ade59\",\" answers\":[2,6],\" duration\":31.771,\" d\":12,\" st\":1785412800000,\" rst\":1785412800012}" }

Send `payload` as `x-kpsdk-cd` exactly as it is. Do not parse and re-serialise it: the key order is part of the value.

Caution

`domain` is the host of the protected API, which is often not the host that served `ips.js`. For Twitch the script comes from `k.twitchcdn.net` but `domain` is `gql.twitch.tv`. A wrong `domain` gives a well-formed answer that the site refuses without saying why.

// SolveProofOfWork returns one x-kpsdk-cd value. Send it unchanged.

func SolveProofOfWork(apiKey string, st int64, ct, domain string) (string, error) {

 body, _ := json. Marshal(map [string]any{" st": st, " ct": ct, " domain": domain})

 req, _ := http. NewRequest(" POST", " https://ksd.antibotapi.com/cd", bytes. NewReader(body))

 req. Header. Set(" x-api-key", apiKey)

 req. Header. Set(" Content-Type", " application/json")

 resp, err := http. DefaultClient. Do(req)

 if err != nil {

 return "", err

 }

 defer resp. Body. Close()

 if resp. StatusCode != http. StatusOK {

 b, _ := io. ReadAll(resp. Body)

 return "", fmt. Errorf(" cd: %d: %s", resp. StatusCode, b)

 }

 var solved struct {

 Payload string ` json:"payload"`

 }

 err = json. NewDecoder(resp. Body). Decode(& solved)

 return solved. Payload, err

}

import requests

 

 

def solve_proof_of_work(api_key: str, st: int, ct: str, domain: str) -> str:

 """ Return one x-kpsdk-cd value. Send it unchanged."""

 r = requests. post(

 " https://ksd.antibotapi.com/cd",

 headers={" x-api-key": api_key},

 json={" st": st, " ct": ct, " domain": domain},

 timeout= 30,

 )

 r. raise_for_status()

 return r. json() [" payload"]

// Returns one x-kpsdk-cd value. Send it unchanged.

async function solveProofOfWork(apiKey, st, ct, domain) {

 const res = await fetch(' https://ksd.antibotapi.com/cd', {

 method: ' POST',

 headers: { ' x-api-key': apiKey, ' Content-Type': ' application/json' },

 body: JSON. stringify({ st, ct, domain }),

 });

 if (! res. ok) throw new Error(` cd: ${ res. status}: ${ await res. text()}`);

 return (await res. json()). payload;

}

## 3. Make the protected request

Send `x-kpsdk-ct` (the new one), `x-kpsdk-h` (from your `/mfc`), `x-kpsdk-v` and `x-kpsdk-cd`. The header order differs from the sensor’s `/tl` post: `accept-language` moves up among the client hints, `x-kpsdk-cd` sits between `x-kpsdk-v` and `user-agent`, and there is no `sec-fetch-storage-access`:

POST /gql HTTP/ 1.1

Host: gql.twitch.tv

connection: keep-alive

content-length: 218

x-kpsdk-ct: 2:AABbHF9lHkY0dHJhbnNwb3J0LXRva2Vu...tXlKQ

sec-ch-ua-platform: "Windows"

accept-language: en-GB

x-kpsdk-h: 

sec-ch-ua: "Google Chrome";v="149", "Chromium";v="149", "Not)A;Brand";v="24"

sec-ch-ua-mobile: ?0

x-kpsdk-v: j-1.2.657

x-kpsdk-cd: {"workTime":1785412800000,"id":"346301404f5e09223dd31225727ade59","answers":[2,6],"duration":31.771,"d":12,"st":1785412800000,"rst":1785412800012}

user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36

content-type: text/plain;charset=UTF-8

accept: */*

origin: https://www.twitch.tv

sec-fetch-site: same-site

sec-fetch-mode: cors

sec-fetch-dest: empty

referer: https://www.twitch.tv/

accept-encoding: gzip, deflate, br, zstd

cookie: ...

Here Chrome sends the page’s single locale (`en-GB`), not the full list it sends to the sensor.

## One proof of work per request

Mint a new one for every protected request. Two requests with the same proof of work are not something a browser sends, and an old one claims a time that is further away with every second. It is free, so there is nothing to save by reusing one. Solve a new payload only when the session itself expires.

## When it fails

| Status | Cause |
| --- | --- |
| `400` | Unreadable JSON, an empty `ct`, or a `domain` we do not support yet. Check the host first: `www.example.com` and `api.example.com` are different. If it is right, ask us to add it. |
| `401` | The API key is missing, wrong or out of balance, or its signature is wrong. |
| `403` | `domain` is not approved for your account. |

A `200` is always a valid proof of work. If the site still refuses the request, check `domain`, then that `ct` is the new token, then `st`, then your request’s fingerprint.

[4] Kasada Bypass API - KPSDK Payload & Proof of Work | DISASM — disasm.dev
https://disasm.dev/kasada-bypass

Kasada Bypass API - KPSDK Payload & Proof of Work | DISASM

# Bypass Kasada with a single API call

Send us the `ips.js` the block page hands you and take back the eight `x-kpsdk-*` headers and the enciphered `/tl` payload, ready to post yourself. Proof of work for every request after that is unlimited and free.

```
# send the sensor script, get the headers and payload back
$ curl -s https://ksd.antibotapi.com/tl \
    -H "x-api-key: $KEY" -H "content-type: application/json" \
    -d @sensor.json

{ "headers": { "x-kpsdk-ct": "…", … }, "payload": "…" }   # you POST it to the site
```

## What Kasada puts in your way

Kasada is two obstacles, not one. There is a payload to earn a session with, and then a cost attached to every single request you make with it.

ips.js · the sensor Blocked, with a script

The block page links a freshly generated `ips.js`. Its query string carries the session token, the SDK version and the manifest.

/tl · the payload One enciphered body

The sensor bundles the machine it claims to be into an enciphered body and posts it. That exchange is what mints the session.

x-kpsdk-cd · proof of work A toll on every request

Each protected request carries its own answer, salted per site. We hand them out free, however many you need.

The payload and the request that carries it have to tell the same story: the user agent you send, the language you claim and the address you send from all appear inside the body. A correct payload from the wrong client is still a block.

## Every copy of the script is different

There is no build to reverse once and reuse. `ips.js` is generated per request, so the handler has to be recovered from the script actually in front of you, and the key that enciphers the payload comes out of that same script. On top of that the body has to describe a machine that holds together - platform, screen, GPU, fonts, timezone, language - because a payload claiming a Windows desktop while the request says otherwise is a contradiction the sensor gets for free. The proof of work is then salted per site, so answers minted for one host are the right shape, the right size, and refused by the next. Run the real thing instead and you are back to a browser farm executing that script for every session, and rebuilding it on every rotation.

## You keep the socket, we do the maths

05 Work x-kpsdk-cd, free

01 Detect the block

The blocked response serves a page linking `ips.js`, with `KP_UIDz`, `x-kpsdk-v` and `x-kpsdk-im` in its query string.

02 Fetch the sensor

Fetch that URL and base64-encode the script it returns. Keep the link: three of the headers come out of it.

03 Solve with the API

POST the script, the link, your user agent and your `Accept-Language` to `/tl`. Back come the headers and the payload.

04 Post it yourself

Decode the payload, POST it to the site as `application/octet-stream`, then take one `/cd` per protected request.

```
curl -X POST https://ksd.antibotapi.com/tl \
  -H "x-api-key: YOUR_API_KEY" \
  -H "content-type: application/json" \
  -d '{
    "ips_link":        "https://www.example.com/ips.js?KP_UIDz=…&x-kpsdk-v=j-1.2.587",
    "script":          "<base64 of ips.js>",
    "user_agent":      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Chrome/146.0.0.0 Safari/537.36",
    "accept_language": "en-GB,en;q=0.9",
    "page_url":        "https://www.example.com/",
    "ip":              "<the proxy IP you will post from>"
  }'
```

Then one call per protected request for the proof of work, quoting the clock `/tl` answered with and the newest session token. It is the same key, and it is never billed.

```
curl -X POST https://ksd.antibotapi.com/cd \
  -H "x-api-key: YOUR_API_KEY" -H "content-type: application/json" \
  -d '{ "st": 1770000000000, "ct": "<latest x-kpsdk-ct>", "domain": "www.example.com" }'

{ "payload": "…" }   # send it as x-kpsdk-cd
```

Chrome on Windows user agents only, and the site has to be one we cover. Full reference in the Kasada docs.

## One HTTP call, not a browser farm

| | DISASM API | Headless browser |
| --- | --- | --- |
| Per session | One HTTP request, solved in the response | Full page load, then the sensor's own work |
| Per request | A free proof-of-work call | The page re-runs the work for you, at page cost |
| Network | We never touch the target; you keep the socket | The browser is the client, proxies and all |
| Infrastructure | An HTTP client, nothing else | A browser fleet, RAM and CPU per worker |
| Maintenance | We track every script rotation | You re-tune on every rotation |
| Detection | Native payload, no automation leaks | webdriver, CDP traces, fingerprint gaps |

## Proof of work is free. Pay for payloads.

A solve is one payload - one `POST /tl`. The `x-kpsdk-cd` answer that every protected request needs afterwards is unmetered on every tier, including the beta. Other vendors bill that work out of the same quota as the payload, so on a site that challenges every request their number is not the number you pay. Prices exclude VAT.

## Kasada bypass questions

What is Kasada, and what is KPSDK?+

KPSDK is the client half of Kasada's bot defence. A blocked response serves a page that links `ips.js`; the sensor runs, posts an enciphered payload to `/tl`, and from then on every request to a protected endpoint carries proof-of-work headers. Miss either half and you are still blocked.

What do I send, and what do I get back?+

You fetch the `ips.js` the block page links and POST it to us with that link, the user agent you will send and your `Accept-Language`. Back come the eight `x-kpsdk` headers and the `/tl` payload as base64. You decode the payload and POST it to the site yourself.

Do you connect to the target site?+

No. We compute and never open a socket to the target, so every request to the site is made by you, from your own address and proxies. That is also why we ask which address you will post from: the payload states a timezone and the request carrying it has to agree.

Is the proof of work billed?+

No. A solve is one payload, which is one `POST /tl`. The `x-kpsdk-cd` proof of work is a separate call, it is unlimited, and it is never metered on any tier including the beta. On a site that challenges every request, that is the difference between paying once and paying per page.

Do I need a headless browser?+

No. It is a plain HTTPS endpoint with a JSON body, so any language with an HTTP client works. Nothing runs Kasada's JavaScript on your side, so there is no browser fleet to host and no automation surface to leak.

Which user agents are supported?+

Chrome on Windows. The device data a payload draws from - platform, screen, GPU, fonts - all describes Windows machines, so a payload sent under any other user agent contradicts itself.

What does it cost?+

Packages run from £45 a month for 25,000 solves to £1,000 a month for 1,000,000, and above 2 million we price it directly from £0.85 per 1,000. Pay as you go is £2.20 per 1,000 solves when it opens at general availability. Proof of work is free on all of them.

How do I get access?+

Kasada is in invite-only beta. Apply from the beta page and we will come back to you; approved accounts start with 10,000 free solves, and proof of work does not count against them. DataDome and Incapsula are open to everyone in the meantime.
