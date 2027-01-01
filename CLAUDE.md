# Mealie Go — Claude Code Briefing Document

Read this entire file at the start of every session before writing any code.
This is the single source of truth for the project.

---

## What is Mealie Go?

Mealie Go is a mobile Android app (React Native + Expo) for the self-hosted recipe manager Mealie.
It lets you and your friends/family browse recipes, plan meals, manage shopping lists, and browse cookbooks — all from your phone, connected to any self-hosted Mealie server.

Target platforms: Android (primary), iOS (secondary).
One codebase via React Native + Expo targeting both.

Play Store package: `com.voriseklabs.mealiego`

---

## Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | React Native 0.86 + Expo SDK 57 (TypeScript) | `blank-typescript` template; upgraded from SDK 53/RN 0.79 on 2026-07-22 for Google Play's Android 16 (API 36) `targetSdkVersion` requirement — see the Expo SDK Upgrades section below |
| Navigation | React Navigation v7 | Bottom tabs + nested native stack navigators |
| Auth / API | Mealie REST API directly | No Supabase — Mealie server IS the backend |
| Token storage | `expo-secure-store` | Auth JWT encrypted at rest |
| Server URL storage | `@react-native-async-storage/async-storage` | Plain AsyncStorage |
| State | React Context + hooks | No Redux |
| Image auth | `{ uri, headers }` on Image source | Mealie images require Bearer token header |
| Build | ADB local builds | Same pattern as GuitarVault and Kindling |

---

## Key Architectural Decision: No Supabase

Unlike GuitarVault and Kindling, this app has NO Supabase backend.
The user's self-hosted Mealie server IS the backend for everything.

Auth flow:
1. User enters server URL + username + password on ConnectScreen
2. App POSTs to `/api/auth/token` (form data, NOT JSON) → gets JWT
3. JWT stored in `expo-secure-store`, server URL in AsyncStorage
4. All API calls use `Authorization: Bearer <token>` header
5. On next app launch, loads saved URL + token, verifies with `GET /api/users/self`

Multi-server: if a friend runs their own Mealie server, they point the app at their URL. App supports one active server at a time (the one they logged into). To switch servers, sign out and reconnect.

---

## Mealie Auth Endpoint (CRITICAL)

```
POST /api/auth/token
Content-Type: application/x-www-form-urlencoded       ← NOT JSON, form data

username=<username>&password=<password>&remember_me=false
```

Response: `{ "access_token": "...", "token_type": "bearer" }`

This is in `src/lib/mealieApi.ts` → `login()` function.

---

## Project Structure

```
MealieGo/
├── CLAUDE.md                      ← this file
├── app.json
├── App.tsx                        ← AuthProvider + StatusBar + RootNavigator
├── package.json
├── tsconfig.json
├── babel.config.js
├── assets/
│   ├── icon.png                   ← copy from Kindling to bootstrap, replace later
│   ├── adaptive-icon.png
│   ├── splash.png
│   └── favicon.png
└── src/
    ├── theme/
    │   └── index.ts               ← herb green palette, all color/spacing/typography tokens
    ├── i18n/
    │   ├── index.ts               ← i18next setup: initI18n(), setLanguage(), SUPPORTED_LANGUAGES, RTL_LANGUAGES
    │   └── locales/*.json         ← per-language strings, en.json is the source of truth for keys; only
    │                                 ConnectScreen + SettingsScreen migrated so far (added 2026-07-18) — most
    │                                 screens still use hardcoded English strings, see Localization section below
    ├── types/
    │   └── index.ts               ← all TypeScript interfaces (Recipe, MealPlan, Shopping, etc.)
    ├── lib/
    │   ├── mealieApi.ts           ← Mealie API client: login(), api.*, recipeImageSource()
    │   ├── localDate.ts           ← localIsoDate(): YYYY-MM-DD in the device's timezone (never toISOString() for meal plan dates)
    │   ├── stepContent.ts         ← splits step text into text + embedded images (token only goes to the user's own server)
    │   ├── collapsePrefs.ts       ← whether step photos / attachments start shown or hidden (AsyncStorage, per device)
    │   ├── unitConversion.ts      ← client-side metric⇄original ingredient/temperature conversion
    │   └── onboarding.ts          ← device-level "has seen welcome screen" flag (AsyncStorage)
    ├── context/
    │   ├── AuthContext.tsx        ← user, serverUrl, token, loading, signIn(), logout(), silent token refresh
    │   └── FavoritesContext.tsx   ← per-user favorite recipe ids, isFavorite(), toggleFavorite()
    ├── hooks/
    │   ├── useRecipes.ts          ← list + search + pagination + tags/categories/tools/foods filters
    │   ├── useMealPlan.ts         ← week-bounded meal plan entries
    │   ├── useShoppingLists.ts    ← lists + useShoppingListDetail (items, toggle, delete)
    │   └── useCookbooks.ts        ← cookbooks + cookbook recipes + create/update/delete
    ├── navigation/
    │   ├── RootNavigator.tsx      ← auth gate → root stack (Welcome/MainTabs/Guide modal) → 5-tab navigator + nested stacks
    │   └── navigateToGuide.ts     ← walks up parent navigators to reach the root-level Guide screen
    ├── components/
    │   ├── RecipeCard.tsx         ← card with auth-gated image + favorite heart, calls useAuth()/useFavorites()
    │   └── EmptyState.tsx         ← icon + title + subtitle
    └── screens/
        ├── auth/
        │   └── ConnectScreen.tsx  ← server URL + username + password → login
        ├── WelcomeScreen.tsx      ← first-launch-only screen (root stack), "View Guide" or "Continue to App"
        ├── GuideScreen.tsx        ← root-level modal, quick-reference sections, scrolls to a section via route param
        ├── RecipesScreen.tsx      ← list, search, tag/category/tool/food filters, favorites-only toggle (full-server, not just loaded page), 🎲 random, 🥕 → Suggestions
        ├── RecipeDetailScreen.tsx ← hero image (upload), tabs, favorite, share links, unit toggle, PDF export, add-to-shopping-list
        ├── RecipeEditScreen.tsx   ← full edit form: name/desc/times/ingredients/steps/tags/categories/notes
        ├── RecipeSuggestionsScreen.tsx   ← "What can I make?" — pick foods/tools on hand, see matching recipes, Clear All
        ├── AddRecipeScreen.tsx    ← modal: import URL or create manually
        ├── MealPlanScreen.tsx     ← week strip + day entries by meal type, add/remove entries, "?" → Guide
        ├── ShoppingListsScreen.tsx       ← list of shopping lists, "?" → Guide
        ├── ShoppingListDetailScreen.tsx  ← items with check-off + add bar, add from meal plan or from multi-selected recipes
        ├── CookbooksScreen.tsx    ← 2-col grid, create/edit/delete cookbooks
        ├── CookbookDetailScreen.tsx      ← recipes in a cookbook, same search/filter/🎲 random as main Recipes list (uses useRecipes(slug))
        └── SettingsScreen.tsx     ← server info, user info, unit system preference, guide link, sign out
```

### Shared recipe list/filter pieces (used by both RecipesScreen and CookbookDetailScreen)
- `hooks/useRecipes.ts` — takes an optional `cookbookSlug` to scope every fetch to one cookbook.
- `hooks/useRecipeFilterOptions.ts` — lazy-loads tags/categories/tools/foods once; exports
  `filterOptionName()` for turning a filter's slug/id back into a display name.
- `components/RecipeFilterModal.tsx` — the tag/category/tool/food picker modal, fully controlled
  (`visible/loading/options/filters/onApply/onClose`), used identically by both screens.
- `components/ActiveFilterChips.tsx` — the removable pill row shown under the search bar.
- `api.getRecipes()` / `api.getRandomRecipe()` both take an optional `cookbook` param that combines
  with `tags`/`categories`/`tools`/`foods`/`search` in the same request (confirmed against Mealie's
  recipe list route — cookbook and the organizer filters aren't mutually exclusive).

---

## Design System

### Theme — Warm Terracotta/Orange, Dark Mode First

Light and dark palettes live in `src/theme/index.ts`. Settings > Appearance picks System, Light or Dark (default System,
saved on the device). There is no static `colors` export: styles are built with `makeStyles(colors => StyleSheet.create(...))`
and read with `useStyles()` inside the component; use `useTheme()` for a colour outside a stylesheet. The values below are
the dark palette.

The palette actually shipped (in `src/theme/index.ts`) is a warm orange-on-near-black scheme
matching the app icon, not the herb-green palette originally planned here — this doc previously
described the wrong colors. Current values:

```typescript
// src/theme/index.ts
colors.background      = '#0F0D0A'
colors.surface         = '#1A1510'
colors.surfaceElevated = '#251C14'

colors.primary         = '#E87830'   // orange
colors.primaryLight    = '#F09850'
colors.primaryDark     = '#C45C18'
colors.accent          = '#4E9E8C'   // muted teal

colors.textPrimary     = '#F4F0EC'
colors.textSecondary   = '#9A8070'
colors.textDisabled    = '#52403A'
colors.textInverse     = '#0F0D0A'

colors.tabBarActive    = '#E87830'
colors.tabBarInactive  = '#4A3428'
```

### Navigation — Root Stack → 5 Bottom Tabs + Nested Stacks

`RootNavigator` is a root-level stack (`Welcome` / `MainTabs` / `Guide`) sitting above the tab
navigator, not just the tab navigator directly — this exists so the onboarding Welcome screen and
the Guide modal can be reached from anywhere without living inside any one tab. `Welcome` is only
ever the initial route on a fresh install (see Onboarding section below); everyday app usage
mounts straight into `MainTabs`.

| Tab | Stack screens |
|---|---|
| Recipes 🍽️ | RecipesList → RecipeDetail, AddRecipe (modal), RecipeEdit |
| Meal Plan 📅 | MealPlanHome → RecipeDetail, RecipeEdit |
| Shopping 🛒 | ShoppingLists → ShoppingListDetail |
| Cookbooks 📖 | CookbooksList → CookbookDetail |
| Settings ⚙️ | Single screen |

### Onboarding (Welcome + Guide)
- **Welcome screen**: shown once, immediately after an explicit sign-in — never for a session
  auto-restored from a saved token on cold start (gated on `AuthContext.justSignedIn`, in-memory
  only, true only inside `signIn()`), AND only if never dismissed before (AsyncStorage flag in
  `lib/onboarding.ts`, device-level — not tied to any one account, so signing out and into a
  different server won't show it again). Both conditions must hold: `showWelcome = justSignedIn
  && !hasSeenWelcome`. Buttons: "View Quick Guide" (→ Guide, with `MainTabs` underneath so closing
  it lands in the app) or "Continue to App".
- **Guide screen**: reachable any time from Settings ("How to Use Mealie Go"), and from small "?"
  buttons on MealPlanScreen and ShoppingListsScreen headers that jump straight to that section.
  Implemented as a `RootStack` modal; `navigateToGuide(navigation, section?)` walks up parent
  navigators via `getParent()` until it finds the one with `Guide` in its route names, so it works
  correctly from screens nested inside a tab's own stack, not just flat tab screens.
- To add a new guide section: add an entry to `SECTIONS` in `GuideScreen.tsx` and to the
  `GuideSection` union in `navigateToGuide.ts`.

---

## API Reference (Mealie v3.x)

All requests: `Authorization: Bearer <token>`, `Content-Type: application/json`.
Base URL: whatever the user entered on ConnectScreen.

### Recipes
| Method | Path | Notes |
|---|---|---|
| GET | `/api/recipes` | `?page=1&perPage=50&search=&orderBy=name` — filters: repeatable `categories=`, `tags=`, `tools=` (slugs) and `foods=` (**UUIDs** — foods have no slug) |
| GET | `/api/recipes/{slug}` | Full recipe with ingredients + instructions |
| POST | `/api/recipes` | Body: `{ name }` → returns slug string |
| POST | `/api/recipes/create/url` | Body: `{ url }` → returns slug string. **Not** `/create-url` (the old path) — current Mealie versions moved this under `/create/url`, grouped with the streaming (`/create/url/stream`) and bulk (`/create/url/bulk`) variants; the old flat path now gets matched by `/recipes/{slug}` instead (treating "create-url" as a slug), which returns 405 since that route doesn't support POST. **The app no longer calls this directly** — only as a fallback when the stream route below 404s (servers older than v3.13.0). |
| POST | `/api/recipes/create/url/stream` | Same body, answered as Server-Sent Events: `progress` `{message}` (translated via `Accept-Language`), then `done` `{slug}` or `error` `{message}`. **This is what URL import uses** (v1.8.2+). See below. |
| PUT | `/api/recipes/{slug}` | Full recipe body. Returns the saved recipe. **Renaming regenerates the slug**, so the old one 404s afterwards: `RecipeEditScreen` passes the returned slug and name to the `RecipeDetail` below it via `popTo`. |
| DELETE | `/api/recipes/{slug}` | |

**URL import must use the stream route — a reverse proxy will time out the plain one (HTTP 524).**
Found 2026-09-14: Ken's Instagram video import failed with `524`, which is **Cloudflare's** "origin
didn't respond within 100s" error, not a Mealie one. Since v3.13.0 a URL import runs through a chain
of scrapers (`scraper_strategies.py`), and a video URL (Instagram/TikTok/YouTube, detected by yt-dlp)
makes the server download the audio, transcribe it with AI, and run an LLM over the transcript
before it has a slug. The plain `/create/url` route awaits all of that before sending a single byte,
so any proxy with a response timeout kills it — **while Mealie keeps working and saves the recipe
anyway**, so the app reported a failure for an import that actually succeeded. The stream route
(PR #7252, also v3.13.0, and what Mealie's own web UI calls) sends headers immediately and events as
it goes. Implemented in `streamRecipeImport()` in `mealieApi.ts`:
- **`XMLHttpRequest`, not `fetch`** — RN's fetch (which this app deliberately uses, see the
  `EXPO_PUBLIC_USE_RN_FETCH` note) can't read a response body incrementally. RN's XHR can: setting
  `onprogress` turns on incremental delivery, and `responseText` grows as chunks arrive.
- 404/405 → falls back to the plain route via `request()`, which also brings the 405
  redirect-downgrade scheme-flip retry along with it.
- `AddRecipeScreen` shows the progress message under the Import button, passing `i18n.language` as
  `Accept-Language` so Mealie's own translations are used — no new locale keys needed.
- **Residual risk**: Cloudflare also has a ~100s *idle* timeout between bytes. Mealie emits no event
  during a single long stage (e.g. transcribing a very long video), so a pathological case could
  still 524. Not seen in testing; the fix for that would be on the server/proxy side, not the app.
- Confirmed working on-device against Ken's Cloudflare-fronted server with the same Instagram URL
  that had 524'd.

**`RecipeIngredient.disableAmount` does not exist on Mealie v3+** — confirmed against Mealie's own
schema (`RecipeIngredientBase` in `mealie/schema/recipe/recipe_ingredient.py`): this field was
present in v2.x but removed entirely by v3. Current servers never return it, and silently ignore it
if sent (Mealie's Pydantic models don't set `extra='forbid'`). Fixed 2026-07-18 after this caused
dead/misleading logic in three places that treated it as if it reliably reflected server state after
a reload (it never does — `!quantity` is the only signal that actually survives a round-trip). It's
still legitimately used as a same-session, client-only signal between `IngredientParseReviewModal`
and `RecipeEditScreen`, before anything is saved — that usage is fine and was left alone. If you're
tempted to read `ing.disableAmount` on anything that came from `api.getRecipe()` or
`api.updateRecipe()`, don't — it will always be `undefined` there.

### List rendering: never render an unbounded option list (filter modal, pickers)
Found 2026-08-26 when Ken reported the filter button felt laggy and "What Can I Make?" was slow to
open. Two separate costs, worth keeping straight because the fix for each is different:

**1. Rendering — the dominant cost.** `RecipeFilterModal`'s `ChipSection` rendered EVERY option as
a real `TouchableOpacity` + `Text` inside a plain `ScrollView` — no cap, no virtualization. **Mealie
seeds thousands of foods** (its `en-US` food seed file alone is ~538 KB), so the foods section could
ask React Native to lay out several thousand native views synchronously before the modal could
appear. This was already bad under the old 1000-item cap and got worse when that cap became
`perPage: -1` (see below). Fixed with the pattern `RecipeSuggestionsScreen`'s own picker already
used: a search box plus a hard render cap (`CHIP_RENDER_CAP = 50`), with **selected options always
rendered** even when the current search text excludes them (otherwise typing looks like it silently
deselects things), and an explicit "showing first 50 of N" line so a partial list is never passed
off as the whole list. Sections at or under the cap render as before, with no search box.
**If you add another option/chip list, cap it — a list that is fine on your server can be thousands
of entries on someone else's.**

**2. Fetching — cache it for the session.** `useRecipeFilterOptions` cached per *hook instance*, so
`RecipesScreen` and `CookbookDetailScreen` each refetched the whole set, and
`RecipeSuggestionsScreen` refetched foods + tools **on every single visit**. These lists describe
the whole server and barely change. Now cached at module level with an `inFlight` promise so
concurrent callers share one round trip; the first open in a session pays for it and everything
afterwards is instant, across all three screens (opening the filter modal now also warms
"What Can I Make?", and vice versa).
**`clearRecipeFilterOptionsCache()` MUST be called on logout** — it's wired into `AuthContext.logout`
alongside `clearCredentials()`. Without it the next account signing into a different server would
see the previous server's tags, categories, tools and foods. Any future module-level cache of
server-scoped data needs the same treatment.

### `perPage: -1` — how to fetch a complete list without silently truncating it
**Mealie interprets `perPage = -1` as "return every match"** — confirmed in
`mealie/repos/repository_generic.py` (`# interpret -1 as "get_all"`, which sets `per_page` to the
full row count and drops the SQL `LIMIT`). **No maximum cap is enforced**, and this has been
present since **v2.0.0**, this app's supported floor. Use it for any "I need the whole list"
fetch — never a large-looking magic number.

Several places in this app previously used a hardcoded cap for exactly this purpose, and every one
of them **silently truncated** on a large library — no error, no partial-results indicator, just
quietly missing data that looked like a working list (found 2026-08-26, after Ken pointed out his
server could hold well over 1000 recipes):
- `useRecipes` full-fetch mode (prep/cook-time filters + the favorites sort) capped at 1000, so a
  favorite or a quick recipe sorting past #1000 alphabetically simply never appeared.
- `RecipesScreen`'s "favorites only" fetch, same 1000 cap, same consequence.
- `getTags`/`getCategories`/`getTools` capped at 200 and `getFoods` at 1000 — these populate the
  filter picker, so options past the cap were just missing from the modal.

All now send `perPage: -1`. **If you add another "fetch the complete set" call, use `-1`** rather
than picking a number that looks big enough; the failure mode of guessing is invisible.

Note the cost this makes explicit rather than creates: any client-side-only feature (the time
filters, the favorites sort, favorites-only) has to pull the entire matching set, because it can
only correctly filter or order what it can see. That's inherent to doing the work client-side, not
a flaw in `-1`. If one of these ever becomes genuinely too slow on a large library, the fix is to
stop full-fetching rather than to re-introduce a cap — Mealie's `queryFilter` supports
`id IN [...]` / `NOT IN [...]`, which would let the favorites sort fetch just the favorites as a
small first block and paginate the rest normally (caveat: URL length on a very large favorite set).

### Recipe list sorting (`orderBy`) — verified column names, not guesses
Added 2026-08-26. `orderBy` takes a column name on Mealie's own `RecipeModel`, **not** the
camelCase field name from the JSON response — sending a name that doesn't resolve to a real column
gets a **400** back (`Invalid order_by statement "..."`, raised by `add_order_by_to_query` in
`mealie/repos/repository_generic.py`), not a silent fallback, so these can't be guessed at.

Confirmed two ways: against the model definitions (`mealie/db/models/recipe/recipe.py` plus the
`created_at`/`update_at` columns on the shared `SqlAlchemyBase`), and against the exact strings
Mealie's own web UI sends (`frontend/app/components/Domain/Recipe/RecipeCardSection.vue`):

| Sort | `orderBy` | Default direction |
|---|---|---|
| Name | `name` | asc |
| Date added | `created_at` | desc |
| Last updated | `updated_at` | desc |
| Rating | `rating` | desc |
| Last made | `last_made` | desc |

- **`updated_at` is a declared SQLAlchemy `synonym` for the real `update_at` column** — both
  resolve, but `updated_at` is what Mealie's own frontend sends, so match that.
- **All five exist as far back as v2.0.0** (checked at that tag directly), which is this app's own
  supported floor per `isOldMealieVersion()` — so no per-version capability check is needed here.
- `orderByNullPosition` (`'first' | 'last'`, Mealie's `OrderByNullPosition` enum) controls where
  NULLs land on nullable columns. This app pins nulls **last in both directions** for `rating` and
  `last_made` — deliberately different from Mealie's web UI, which puts them first when ascending.
  "Lowest rated first" leading with a wall of *unrated* recipes ahead of the actual 1-star ones
  isn't what anyone means by that sort. Older servers that predate this param simply ignore it
  (it's a `Depends`-model query param, and FastAPI drops unknown ones), so it's safe to always send.
- **"Favorites first" has no server-side equivalent and never will** — favorites are per-user rows
  in a separate ratings table, not a column on the recipe — so it's the one client-side sort. Like
  the prep/cook-time filters and the "favorites only" toggle, selecting it makes `useRecipes` pull
  the whole matching set in one page (`perPage: 1000`) and disables pagination, since a client-side
  sort can only order what it can see.

`src/lib/recipeSort.ts` owns all of the above (`SORT_OPTIONS`, `nextSort()`, `sortQueryParams()`,
`applyClientSideSort()`); `RecipeSortBar` + `RecipeSortModal` are the UI, used identically by
`RecipesScreen` and `CookbookDetailScreen`. Tapping the active option reverses it, tapping a
different one starts it at that option's own default direction — same interaction as Mealie's web
UI, and what was asked for.

### Images & Assets (CRITICAL: use recipe UUID, not slug)
`{serverUrl}/api/media/recipes/{recipeId}/images/original.webp`
`{serverUrl}/api/media/recipes/{recipeId}/assets/{fileName}`
Media endpoints take the recipe **UUID** (`recipe.id`), NOT the slug — a slug returns a 422
"input should be a valid uuid" error. Use `recipeImageSource(serverUrl, token, recipe.id, recipe.image)`
from `mealieApi.ts` which returns `{ uri, headers }` for the Image source prop — the 4th arg
(`recipe.image`, Mealie's own cache-key/version string) busts the RN Image cache after a re-upload.

| Method | Path | Notes |
|---|---|---|
| PUT | `/api/recipes/{slug}/image` | Multipart: `image` (file) + `extension` (form field). Returns `{ image: <newVersion> }`. Uses **slug** here, unlike the read path above. |
| POST | `/api/recipes/{slug}/assets` | Multipart: `name`, `icon` (mdi-* string), `extension`, `file`. Returns `RecipeAsset`. |

### Favorites & Ratings (per-user, NOT the same as `recipe.rating`)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/users/{userId}/favorites` | Returns `{ ratings: [{ recipeId, rating, isFavorite }] }` |
| POST/DELETE | `/api/users/{userId}/favorites/{slug}` | Add/remove favorite |
| GET | `/api/users/self/ratings/{recipeId}` | The user's own rating. 404 = not rated |
| POST | `/api/users/{userId}/ratings/{slug}` | Body: `{ rating }`. 0 clears it; null means "leave unchanged" |

`recipe.rating` is the average of all users' ratings and can't be written through
`PUT /api/recipes/{slug}`: Mealie recalculates it on save (`calculate_rating` in
`mealie/db/models/recipe/recipe.py`, checked at v2.0.0 and v3.33.0). The star UI did exactly that
until issue #3, so ratings never saved. It now reads and writes the user's own rating.

### Share Links (public, no-login recipe view)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/shared/recipes?recipe_id=` | List this recipe's share tokens |
| POST | `/api/shared/recipes` | Body: `{ recipeId, expiresAt }` (ISO date, defaults to +30 days) |
| DELETE | `/api/shared/recipes/{id}` | Revoke a share link |

Public link format for recipients (Vue SPA route, not an API route):
`{serverUrl}/g/{groupSlug}/shared/r/{tokenId}` — `groupSlug` comes from `UserProfile.groupSlug`
(`GET /api/users/self` field `group_slug`).

### Meal Plans
| Method | Path | Notes |
|---|---|---|
| GET | `/api/households/mealplans` | `?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD&perPage=100` |
| GET | `/api/households/mealplans/today` | Returns array (not paginated) |
| POST | `/api/households/mealplans` | Body: `{ date, entryType, title?, recipeId? }` |
| DELETE | `/api/households/mealplans/{id}` | id is a number |

### Shopping Lists
| Method | Path | Notes |
|---|---|---|
| GET | `/api/households/shopping/lists` | `?perPage=50` |
| GET | `/api/households/shopping/lists/{id}` | Returns list + `listItems` array |
| POST | `/api/households/shopping/lists` | Body: `{ name }` |
| DELETE | `/api/households/shopping/lists/{id}` | |
| POST | `/api/households/shopping/items` | Body: `{ shoppingListId, note, isFood, checked }`. **Replies with `{ createdItems, updatedItems, deletedItems }` (Mealie 3.x), not the item.** Text already on the list is merged into that line and comes back in `updatedItems`. |
| PUT | `/api/households/shopping/items/{id}` | Full item body to update. Same wrapper reply. |
| DELETE | `/api/households/shopping/items/{id}` | |
| POST | `/api/households/shopping/lists/{id}/recipe` | **Body is a JSON array**, even for one recipe: `[{ recipeId, recipeIncrementQuantity }]`. Omit `recipeIngredients` and the server pulls each recipe's full ingredient list itself. The original code here sent a bare object instead of an array — would have 422'd the first time it was actually exercised; fixed as `api.addRecipesToShoppingList()`. There's also a deprecated singular `/recipe/{recipe_id}` route; don't use it, the bulk one replaces it. |
| POST | `/api/households/shopping/lists/{id}/recipe/{recipeId}/delete` | Removes/decrements exactly the ingredients that recipe contributed. Body: `{ recipeDecrementQuantity }` (defaults to 1 server-side; the app always sends 1). `api.removeRecipeFromShoppingList()`. **Not** the same shape as the deprecated singular *add* route above — this one has a `/delete` suffix and is the real, non-deprecated removal endpoint. |

**Shopping labels come from `GET /api/groups/labels`, not `/api/households/shopping/labels`.** The household
route does not exist in Mealie 3.x: the server answers it with its web page (HTTP 200, HTML), `json()` throws, and
`useShoppingListDetail` swallows that, so the list silently never grouped by label (Produce, Meat, Dairy...).
`groupByLabel` (`src/lib/shoppingGroups.ts`) builds the sections in label order and keeps any item whose label no
longer exists in an unlabelled section instead of dropping it.

**Adding or checking off an item (reply shape).** Mealie 3.x answers `POST`/`PUT` on shopping items with
`{ createdItems, updatedItems, deletedItems }`, not the item; older servers answered with the item. The app used to put
that reply straight into the list, so a new row had no text and showed the fallback "Item" (and a checked row broke the
same way) until the next refresh. `normalizeItemChanges` (`src/lib/shoppingItems.ts`, used by `api.addShoppingItem` and
`api.updateShoppingItem`) reads both shapes and `applyItemChanges` applies created/updated/deleted to the list; the row
label (`itemLabel`) skips an empty `display`. Mealie shows a typed item with a leading quantity ("1 paper towels") because
it defaults the quantity to 1; sending `quantity: 0` shows just the text.

**"Merge duplicates" (`planMerge` in `src/lib/shoppingMerge.ts`) groups by identity, never by note.** Two items are
duplicates only if they are the same food *and* the same unit, or identical free-text lines with no food;
either way the quantities are added, never dropped. A food or unit that arrives without an id is matched by
name, and an item that has a food never falls back to its note. Updates are sent before deletes and the list
is re-read afterwards, so a failed request cannot lose a quantity. The note is free text, usually a prep instruction ("chopped"), and an earlier
version that grouped by `note ?? food.name` merged unrelated foods that shared a note and summed their
quantities (a list whose items were all noted "for <recipe>" became "17 lb sausage, 16 onions"). The button's
count and the merge both come from `planMerge`, so they cannot disagree.

**Recipe↔shopping-list association is tracked server-side, confirmed against Mealie's actual schema**
(`mealie/schema/household/group_shopping_list.py`, v3.21.0) — this isn't a client-side inference:
- `GET .../lists/{id}` (`ShoppingListOut`) includes `recipeReferences`: one entry per recipe that's
  been added to the list, each carrying `recipeId`, `recipeQuantity` (times added), and the full
  `recipe` summary (name/image/slug) — enough to render a "recipes on this list" chip row with zero
  extra fetches.
- Each item in `listItems` (`ShoppingListItemOut`) ALSO carries its own `recipeReferences` —
  per-ingredient-line attribution (an item can have more than one entry if the same ingredient was
  pulled in by more than one recipe and got merged). This is what makes "filter items by recipe"
  possible client-side, not just "show which recipes are on the list."
- Manually-added items (typed in free-form, not from a recipe) simply have an empty/absent
  `recipeReferences` — they never match any recipe filter, which is the correct behavior.
- `ShoppingListDetailScreen`'s recipe-chip row (added alongside the above endpoint, same session):
  tap a chip to filter the ingredient list to just that recipe (both checked and unchecked
  sections); tap again (or the "show all items" link that appears while filtered) to clear it. Tap
  the ✕ on a chip to remove that recipe and its ingredients via the endpoint above, with a confirm
  Alert first. Types: `ShoppingListRecipeRef` (list-level) and `ShoppingListItemRecipeRef`
  (item-level) in `types/index.ts`.

**"From Meal Plan" now supports arbitrary week selection, not just the current week.** Confirmed
Mealie's own meal-plan endpoint (`GET /api/households/mealplans?start_date=&end_date=`) already
takes an arbitrary date range server-side — the "only ever adds this week" behavior was a pure
client-side limitation (`ShoppingListDetailScreen` hardcoded `mondayOfWeek(now)`/`+6 days`), not a
server one. Tapping "🗓 From Meal Plan" now opens a week-picker modal (6 weeks back through 6 weeks
forward from the current week, current week pre-checked, multi-select) instead of immediately
adding. `useShoppingLists.ts`'s `addFromMealPlanWeeks(weeks)` fetches all selected weeks in
parallel, unions the distinct recipe ids across them (so a recipe planned in two selected weeks
isn't added twice), and calls the existing bulk add-recipe endpoint once. Replaces the old
single-week-only `generateFromMealPlan`.

### Recipe Suggestions ("What can I make?")
| Method | Path | Notes |
|---|---|---|
| GET | `/api/recipes/suggestions?foods=&tools=&limit=` | `foods`/`tools` are repeatable UUID query params (the ones the user picked for this query). Returns `{ items: [{ recipe, missingFoods, missingTools }] }`. Also honors persistent per-household "on hand" flags (`includeFoodsOnHand`/`includeToolsOnHand`, default true) — we don't expose a UI for setting persistent on-hand status, only the per-query food/tool picker in `RecipeSuggestionsScreen`. |

### Organizers (filter option lists)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/organizers/tags` | `?perPage=200` |
| GET | `/api/organizers/categories` | `?perPage=200` |
| GET | `/api/organizers/tools` | `?perPage=200` |
| GET | `/api/foods` | `?perPage=1000` — filter by `foods=` uses the food **id** (UUID) |

### Cookbooks
| Method | Path | Notes |
|---|---|---|
| GET | `/api/households/cookbooks` | `?perPage=50` |
| GET | `/api/recipes?cookbook={slug}` | Recipes in a cookbook |
| POST | `/api/households/cookbooks` | Body (`CookbookInput`): `{ name, description, public, position, queryFilterString }` |
| PUT | `/api/households/cookbooks/{id}` | **Full replace**, not a patch — resend all fields |
| DELETE | `/api/households/cookbooks/{id}` | |

Mealie's newer cookbooks are backed by a `queryFilterString` (query-builder syntax) rather than a
manual recipe list. We don't build a query-filter UI — cookbooks created in-app default to an
empty filter string, same as the "no filter" default.

### Auth / User
| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/token` | Form data (NOT JSON): `username, password, remember_me` |
| GET | `/api/users/self` | Returns UserProfile (includes `groupSlug`, used for share links) |
| POST | `/api/auth/refresh` | Re-signs a **still-valid** token for a fresh one. Cannot recover an already-expired token — must be called proactively, not reactively on 401. **Was GET until Mealie v3.25.0 (#8200, 2026-09-02), which removed GET — flagged in its release notes as a breaking change for app developers.** `api.refreshToken()` sends POST and falls back to GET on any non-401 failure (old servers 405 the POST), accepting only a JSON body with `access_token` — on v3.25+ a GET returns **200 with the SPA's HTML shell** (seen on Ken's live v3.32.0), so a 200 alone proves nothing; and bypasses `request()` (whose any-405-means-redirect-downgrade retry is wrong here). Refuses long-lived API tokens with a 400 on v3.25+. `AuthContext` checks every 15 min + on foreground + right after sign-in/restore, and refreshes once past the halfway point of the token's own `iat`..`exp` (6h cadence if no `iat`); never for `long_token` API tokens. |
| GET | `/api/auth/oauth/native/config` | **Unauthenticated, v3.23.0+ (#7804).** `{ authorization_endpoint, client_id, scope }` for a native PKCE request. 404 = OIDC off or older server → app falls back to the WebView flow. |
| POST | `/api/auth/oauth/native/token` | **v3.23.0+.** JSON `{ code, code_verifier, redirect_uri, nonce }` → `{ access_token, token_type, expires_in }`. Mealie does the code exchange server-side (with the client secret, or without one when the admin sets `OIDC_NATIVE_CLIENT_ID` + `OIDC_NATIVE_CONFIDENTIAL=false`, v3.29.0+, for Google/Microsoft). |
| GET | `/api/app/about` | **Unauthenticated.** Returns `AppInfo`: `version`, `enableOidc`, `oidcProviderName`, `allowPasswordLogin`. `ConnectScreen` calls this on server-URL blur (`getAppInfo()` in `mealieApi.ts`) to decide whether to show password fields, an OIDC button, or both — fails soft to `null` (password fields shown) on any error so it can never regress the existing login path. |
| GET | `/api/auth/oauth` | Kicks off Mealie's server-side OIDC redirect. See "SSO / OIDC login" below — opened in an embedded WebView, not called directly. |

### Comments
| Method | Path | Notes |
|---|---|---|
| GET | `/api/recipes/{slug}/comments` | List a recipe's comments |
| POST | `/api/comments` | Body: `{ recipeId, text }`. **Not** `/api/recipes/comments` — confirmed against Mealie's actual router (`APIRouter(prefix="/comments", ...)`, mounted top-level, NOT nested under `/api/recipes`) — the old path here doesn't exist on any Mealie version and 404s/405s every time. This was shipped broken and never exercised against a live server until a user reported it (fixed 2026-07-18). |
| DELETE | `/api/comments/{commentId}` | Same prefix correction as above |

### SSO / OIDC login

**Current state (v1.9.1, 2026-12-14) — read this first; the WebView history below is now the fallback.**
- **Primary path: Mealie's native-app OIDC flow in the system browser** (`lib/nativeOidc.ts`). The
  SSO button calls `getNativeOidcConfig()`; if the server answers, the app builds its own
  authorization-code + PKCE (S256) request with `state` and `nonce`, opens it with
  `expo-web-browser`'s `openAuthSessionAsync` (Custom Tabs), catches the redirect at
  **`com.voriseklabs.mealiego:/oauth/callback`** (`OIDC_NATIVE_REDIRECT_URI`; `app.json` `scheme`
  registers the intent filter), checks `state`, and POSTs the code to `/api/auth/oauth/native/token`.
  New deps: `expo-web-browser`, `expo-crypto` (random bytes + SHA-256).
- **The server admin must register that redirect URI on the OIDC client at their provider** —
  Mealie's docs say so explicitly; the provider's redirect-URI allowlist is the access control. The
  Connect screen shows the URI in a selectable hint under the SSO button. The URI contains a period
  on purpose: Google only accepts reverse-domain custom schemes. Google/Microsoft additionally need
  `OIDC_NATIVE_CLIENT_ID` + `OIDC_NATIVE_CONFIDENTIAL=false` on the server (Mealie v3.29.0+, see
  Mealie's oidc-v2 docs, "Native and mobile clients").
- An unregistered redirect URI looks like a **cancel** from the app's side (the provider shows its
  own error page and never redirects), so a closed browser gets an alert naming the URI, with
  "Sign in inside the app" → the WebView modal. Redirect errors / exchange failures show a
  diagnostic line, same convention as the WebView's.
- Native flow needs Mealie **v3.23.0+**; older servers (404 on the config route) go straight to the
  WebView modal, unchanged.
- **Why SSO "didn't exist" for users on current Mealie:** the WebView detection probed
  `GET /api/auth/refresh`, which v3.25.0 removed (405). So from 2026-09-02 on, the WebView flow
  could never complete on an up-to-date server — the manual check would have reported
  `http-405 Method Not Allowed`. The probe now tries POST and falls back to GET on any non-401 failure
  (`REFRESH_FETCH_JS` in `OidcLoginModal.tsx`). Cookie auth on POST refresh confirmed in v3.33.0
  source (`get_auth_token` cookie fallback, no CSRF check). Since v3.29-ish the server sets the
  session cookie itself again via `Set-Cookie` (non-httpOnly), but the probe doesn't care either way.
- **Connect screen layout (v1.9.1)**, driven by `/api/app/about` (checked on URL blur, on picking
  a saved server, and 600ms after proxy headers change; stale answers are dropped via a request
  counter):
  - SSO on: the "Log in with {provider}" button is the **primary** (filled) action at the top; the
    password form follows under "or sign in with a password", with Connect in outline style.
  - SSO on + `oidcRedirect` (Mealie's `OIDC_AUTO_REDIRECT`): the password form is collapsed behind
    "Use a password instead". Never auto-launches the browser.
  - `allowPasswordLogin: false`: SSO button only, plus "This server requires SSO sign-in".
  - Unknown/unreachable: plain password form, as always.
  - Servers signed into via SSO are remembered (`getSsoServers`/`addSsoServer`, AsyncStorage,
    URLs only) and listed in the saved-server dropdown; picking one doesn't pop the keyboard.
  - Each dropdown entry has a ✕ that, after a confirm, forgets the server (`removeSavedServer`):
    its saved accounts and passwords, SSO entry, and remembered proxy headers. Added at Ken's
    request after testing left a stray entry with no way to remove it.
- **`OidcLoginModal` uses `incognito`** (clears Android's CookieManager when the WebView opens).
  Found testing: without it, Mealie's session cookie survived the app's sign-out, and the next SSO
  tap silently signed back in as the previous user. RN's fetch shares that cookie jar, which is
  harmless since the app authenticates with bearer tokens only.
- **Tested on-device 2026-12-14 against a mock Mealie + mock IdP** (a Python script served to the
  phone over `adb reverse tcp:8765 tcp:8765`, server URL `http://localhost:8765`), all passing:
  - current server: native flow end to end (Custom Tab opened; PKCE S256, nonce and redirect URI
    verified server-side), then an immediate POST refresh;
  - redirect URI not registered: the provider's error page, then the "not completed" alert, then
    in-app sign-in with POST refresh via the session cookie;
  - old server (v3.20-like): straight to the WebView; probe POST 405 then GET; and the app's own
    refresh POST 405 then GET;
  - auto-redirect and SSO-only layouts.
  Not tested against a real IdP or a real Mealie OIDC setup. If reported broken, ask for: Mealie
  version, provider, whether the redirect URI was registered, and the diagnostic line.

Added 2026-07-18 after user feedback ("no SSO support?") plus a related finding: `allowPasswordLogin`
can be `false` for a server configured SSO-only, which before this fix meant the app simply couldn't
log in at all, with zero explanation.

Confirmed against Mealie's own OIDC implementation (`mealie/routes/auth/auth.py`) and its published
docs (docs.mealie.io/documentation/getting-started/authentication/oidc) that the flow is designed
**only** for Mealie's first-party web app: the OIDC provider's `redirect_uri` is hardcoded to
Mealie's own `{serverUrl}/login` (custom app schemes aren't supported), where Mealie's own SPA
(`login.vue`) detects the `?code=&state=` callback client-side and completes the exchange itself via
`GET /api/auth/oauth/callback`, storing the result in a plain (**non-httpOnly**) `mealie.access_token`
cookie — confirmed via the frontend's own `nuxt.config.ts` (`AUTH_TOKEN` constant) and
`use-token-cookie.ts` (Nuxt's client-side `useCookie`, which by construction can never set httpOnly,
since only a `Set-Cookie` response header can do that).

Rather than reimplementing that exchange ourselves, `OidcLoginModal.tsx` opens
`{serverUrl}/api/auth/oauth` in an embedded WebView (`react-native-webview`, added 2026-07-18) and
lets Mealie's own SPA complete the entire flow untouched — including the provider redirect and the
code exchange — then reads the resulting cookie via `injectedJavaScript` (a self-clearing
`setInterval` poll for `document.cookie`'s `mealie.access_token`, since the cookie only appears after
an async XHR the SPA fires post-load, not at page-load time). A `?direct=1` redirect back to
Mealie's own login page is Mealie's own failure signal (see `login.vue`'s `oauthAuthenticate` catch
block) and is treated as a cancel. `ConnectScreen` proxies proxy-headers (see above) onto the
WebView's *initial* request only — `react-native-webview`'s `headers` prop doesn't apply to
subsequent in-WebView navigations, a known library limitation, so a proxy header requirement that
covers the OIDC provider's own domain (not just Mealie's) won't be honored past the first hop.

**Field history — how the detection strategy evolved (important context before touching this):**
- v1.3.0 read `document.cookie` for `mealie.access_token`. First live report (2026-07-18,
  Authentik): login visibly completed inside the WebView, app never picked it up.
- v1.3.4 hardened the cookie read (quote-stripping, redundant per-load check, a manual
  "I've signed in — Continue" button). Same user reported the **manual button also failed** —
  proving `document.cookie` genuinely cannot see the session on their setup, ruling out timing.
- v1.4.0 (current): after a proper deep-dive into Mealie's docs/source (at Ken's direction —
  research before another guess), the cookie is now **never read at all**. Two findings made a
  version-proof approach possible:
  1. **Mealie's backend accepts the auth cookie in lieu of an `Authorization` header on every
     version checked** — `get_current_user` in `mealie/core/dependencies/dependencies.py` falls
     back to `request.cookies["mealie.access_token"]`, both in current code and in pre-Nov-2025
     versions.
  2. **Cookie mechanics genuinely changed between versions users run**: commit `07ecd886`
     ("Remove backend cookie and use frontend for auth", #6601, Nov 2025) moved cookie-setting
     from backend `Set-Cookie` to frontend JS — so httpOnly-ness/flags/behavior vary by server
     version, and proxies can rewrite cookie flags on top of that. Reading `document.cookie` is
     structurally fragile; asking the server isn't.
  So `OidcLoginModal.tsx`'s injected JS now fetches `{serverUrl}/api/auth/refresh` from inside the
  page with `credentials: 'include'` — the WebView attaches whatever session cookie exists, in
  whatever form (httpOnly included), and the JSON response yields a fresh `access_token` that
  injected JS can always read. Origin-guarded (`location.origin` vs. the server URL's origin) so
  probes no-op on the identity provider's pages mid-redirect; the fetch uses the full `serverUrl`
  as base so Mealie `SUB_PATH` installs work. The 2s poll, the per-`onLoadEnd` check, and the
  manual button all share this one mechanism.

**API-token sign-in (v1.4.0)** — the guaranteed path for SSO users, independent of the WebView
entirely: Mealie's documented third-party mechanism is long-lived API tokens (web UI → user
profile → API Tokens; 5-year JWTs created by `mealie/routes/users/api_tokens.py`, validated by the
same `get_current_user` path as any Bearer token — confirmed in source). ConnectScreen has a
collapsed "Sign in with an API token instead?" section (mirrors the proxy-header pattern); the
pasted token goes through `completeTokenSignIn()` (renamed from `handleOidcSuccess` — shared by
the OIDC modal's success path, since both flows end the same way: a bearer token validated via
`api.getSelf()`). (Before v1.9.1 the silent refresh swapped a pasted 5-year token for a short-lived
one on older servers; it now skips `long_token` tokens entirely, and v3.25+ servers refuse that
exchange anyway.)

**Still not confirmed working end-to-end** (no OIDC test server available), but v1.4.0's approach
is grounded in confirmed backend behavior rather than assumptions about cookie storage — and the
API-token path works regardless. If the refresh-probe approach is reported broken too, get the
user's exact Mealie server version first; `/api/auth/refresh` + cookie fallback existing on their
version is the thing to verify.

**Diagnostic detail on failure (v1.4.1)** — added after being asked directly whether a fallback
readout existed for exactly this "still doesn't work" case (it didn't, until this). The manual
"I've signed in" check's `not-found` message now carries a `reason` string reported by the injected
JS: `wrong-origin: currently on <url>` (WebView wasn't on the Mealie origin when checked — useful if
a redirect landed somewhere unexpected), `http-<status> <statusText>` (server reached but rejected
the request), `fetch-error: <message>` (network/CORS failure, never reached the server), or
`unexpected-response: <truncated body>` (200 OK but no `access_token` in the JSON). Shown verbatim
in the alert (deliberately untranslated — it's meant to be relayed back in a bug report, not
localized UI copy). If SSO is reported broken again, ask for this exact string before guessing
further — it should make the next diagnosis a single round-trip instead of several.

### Localization (i18n) — full app coverage as of v1.6.0
Added 2026-07-18 after user feedback ("we need language support!"). This app's UI had ~15 screens
and 500+ hardcoded English strings — translating everything in one pass wasn't realistic, so this
shipped as an infrastructure-plus-pilot (`ConnectScreen` + `SettingsScreen` first) and was completed
screen-by-screen over several sessions per Ken's "keep going" direction (2026-07-19). **As of
v1.6.0 every screen and shared component in the app is translated into all 11 supported
languages** — see the full namespace list below. If you add a NEW screen or string going forward,
it needs a translation key + `t()` call the same way, in all 11 locale files — this is no longer a
"some screens still need migrating" situation, it's "don't regress this."

- `src/i18n/index.ts` — `initI18n()` (call once at startup, before anything using
  `useTranslation()` renders — `App.tsx` gates its first render on this), `setLanguage()`,
  `SUPPORTED_LANGUAGES`, `RTL_LANGUAGES`. Uses `i18next` + `react-i18next`; device locale detected
  via `expo-localization`, manual override persisted in AsyncStorage (`mealie_go.language`) and
  takes priority over the device locale on next launch.
- **`initI18n()` must never reject** — `App.tsx`'s entire first render is gated on this promise
  settling, so a rejection would mean a permanent blank screen for every user, not just a missing
  translation. Every internal step (AsyncStorage read, `Localization.getLocales()`, `i18next.init`)
  is individually try/caught with an English fallback, plus a defensive `.catch()` at the call site
  in `App.tsx` as a second line of defense. Keep this property if you touch this file.
- 11 languages as of 2026-07-18: English (baseline/source of truth for keys), Chinese
  (Simplified), Hindi, Spanish, French, Arabic, Bengali, Russian, Portuguese, Urdu — chosen as "top
  10 world languages by total speakers" per Ken's request, not by this app's actual userbase —
  plus **German, added by direct user request** (v1.4.0). **All non-English files are
  AI-translated, not yet reviewed by a native speaker of each language** — treat as a reasonable
  starting point, not verified-correct copy. If a user reports a translation is wrong or awkward,
  that's expected until someone fluent reviews it.
- Translated surfaces (complete, v1.6.0): `ConnectScreen` (incl. proxy-header + API-token
  sections), `SettingsScreen`, `OidcLoginModal` (`"oidc"`, v1.4.0), `GuideScreen` + `WelcomeScreen`
  (`"guide"`/`"welcome"`, v1.5.0), `RecipeFilterModal`, `FoodOrUnitPicker`, `CookModeModal`,
  `ActiveFilterChips`, `lib/timeEstimate.ts` (shared components, v1.5.1), the Recipes-tab flow —
  `RecipesScreen`, `AddRecipeScreen`, `RecipeSuggestionsScreen` (`"recipes"`/`"addRecipe"`/
  `"suggestions"`, v1.5.2), the Meal Plan/Shopping/Cookbooks tabs — `MealPlanScreen`
  (`"mealPlan"`), `ShoppingListsScreen` + `ShoppingListDetailScreen` (`"shopping"`),
  `CookbooksScreen` + `CookbookDetailScreen` (`"cookbooks"`, reuses `recipes.*` keys for
  identical empty/random-recipe states — v1.5.3), `IngredientParseReviewModal`
  (`"ingredientReview"`) + `RecipeDetailScreen` (`"recipeDetail"`, ~1093 lines, v1.5.4), and
  finally `RecipeEditScreen` (`"recipeEdit"`, ~875 lines, v1.6.0 — reuses several `recipeDetail.*`
  attachment keys since both screens show an identical attachments list).
  `GuideScreen`'s tip lists use `t(key, { returnObjects: true })` to get an array back instead of a
  string — needed any time a key's value is an array/object, not a plain string.
- **PDF export content is translated too (v1.5.4)** — `RecipeDetailScreen.tsx`'s
  `buildRecipePdfHtml()` is a plain function (not a component, can't use `useTranslation()`), same
  situation as `lib/timeEstimate.ts`: imports the raw `i18n` default export and calls `i18n.t(...)`
  directly. Since this file ALSO has a component that calls `useTranslation()`, its destructured
  `i18n` (the per-component instance, used for `.language`) would otherwise shadow the
  module-level `import i18n from '../i18n'` used by the plain function below it — renamed the
  component's destructured value to `i18nInstance` to keep both usable side by side. Watch for the
  same collision if another screen mixes a plain non-React helper function with `useTranslation()`
  in the same file.
- **`"common"` namespace (added v1.5.1)** holds words repeated across many screens (`cancel`,
  `clearAll`, `apply`/`applyWithCount`, `createOption`, `noMatchesCreateNew`, `searchOrTypeNew`) —
  reuse these in new screens instead of adding duplicate per-screen copies of "Cancel" etc. Older
  already-shipped screens (`oidc.cancel`, `settings.cancel`) predate this and weren't retrofitted;
  harmless duplication, not worth churning.
- **Translating a plain (non-React) lib file** — `lib/timeEstimate.ts` needs strings (time labels)
  but can't use the `useTranslation()` hook since it's not a component. Pattern: `import i18n from
  '../i18n'` (the raw i18next instance, exported as default) and call `i18n.t(...)` directly. Only
  safe because everything that DISPLAYS these strings is itself a translated component that
  re-renders on language change, which re-invokes the formatting function with the new language —
  a **static const computed once at module load would freeze at whatever language was active
  then**; that's why `TIME_BUCKETS` became a `getTimeBuckets()` function instead. Apply the same
  fix if another plain lib file needs translating.
- **Arabic and Urdu are RTL languages, and only their text content is translated so far** — actual
  right-to-left layout mirroring (`I18nManager.forceRTL()`) is not implemented. RN requires an app
  restart for an RTL flip to visually take effect (it can't be applied to an already-mounted tree),
  which will need its own dedicated implementation + testing pass, not a small add-on.
- To migrate another screen: add its keys to `src/i18n/locales/en.json` under a new top-level
  namespace (e.g. `"recipes": {...}`, matching the `"connect"`/`"settings"`/`"oidc"` pattern
  already there), add the same keys to all 10 other locale files, then swap the screen's hardcoded
  strings for `t('namespace.key')` via `useTranslation()`. Do this screen-by-screen, not as one
  giant sweep — it's much easier to review and verify a handful of screens at a time than the
  whole app at once.

### Custom proxy headers — not a Mealie API, a reverse-proxy concern
Added 2026-07-17 after user feedback: some self-hosted setups put Mealie behind a reverse proxy
that gates access on its own header-based auth (Cloudflare Access's `CF-Access-Client-Id`/
`CF-Access-Client-Secret`, Authelia, an Nginx config checking a shared API-key header, etc.) —
without sending that header, every request gets blocked by the proxy before it ever reaches
Mealie's own auth. `ConnectScreen` has a collapsed "Using a proxy header?" link (hidden by default
so it doesn't clutter the common case) that expands to repeatable header name/value rows plus
their own "remember or not" toggle, independent of the account's.

Storage/plumbing lives in `mealieApi.ts`:
- `getProxyHeaders()`/`saveProxyHeaders()` — the **active session's** headers, in
  `expo-secure-store` (values can be secrets), read fresh by `request()`/`requestMultipart()`/
  `login()` on every call and merged into the outgoing headers. Persists across app restarts like
  the auth token does, cleared on logout by `clearCredentials()`.
- `getSavedProxyHeadersForServer()`/`saveProxyHeadersForServer()`/`removeSavedProxyHeadersForServer()`
  — a separate per-server-URL "remembered" copy (also SecureStore), offered back when that server
  is picked from the Connect screen's saved-server dropdown. Independent of the account
  remember-toggle — someone can remember the proxy header without remembering their password, or
  vice versa.
- `login()` sends these headers on the `/api/auth/token` call too, since the proxy sits in front of
  that endpoint as well, not just authenticated requests.

**Two real bugs found and fixed 2026-07-19**, after a different user reported "the headers should
work, I only get invalid username, but it can't be wrong — same credentials connect locally":
- `headersToRecord()` trimmed the header **name** but never the **value**. A pasted API key with
  invisible leading/trailing whitespace (easy to pick up from a web page/terminal/password manager)
  went out byte-for-byte wrong; most reverse proxies exact-match header values, so one stray space
  silently breaks it. Now trims both.
- `login()`'s error handling swallowed **any non-JSON response** into a hardcoded "Invalid username
  or password", regardless of actual cause. Mealie's own auth handler always returns JSON; a
  non-JSON response (HTML block page, WAF, load balancer) means something in front of Mealie
  rejected the request before credentials were ever checked — exactly what a wrong/rejected proxy
  header produces, and exactly what this bug mislabeled as a bad password. Fixed to: real `detail`
  from Mealie (e.g. "User is locked out", HTTP 423) → show it; valid JSON with no usable detail
  (Mealie's own bare 401 for wrong credentials) → keep the friendly message; **not valid JSON at
  all → show the raw `status: body snippet`** instead of guessing it's a credentials problem.
  `request()` already did the equivalent for authenticated calls; `login()` now matches it.

Root cause not confirmed for the reporting user specifically (no way to reproduce their exact proxy
setup) — both fixes are real and worth having regardless. If reported broken again, the improved
error message itself should now carry the actual diagnosis.

### Unit system toggle & PDF export — no server API, done client-side
Mealie's own server-side unit-conversion feature (`GET /api/recipes/{slug}/conversions`) was an
**unmerged, unreleased PR** as of 2026-07 (targets `mealie-next`, not in any stable release) — do
not build against it, it'll break for most self-hosted servers. Instead `src/lib/unitConversion.ts`
does a simple client-side original⇄metric conversion (volume/mass unit tables + °F→°C regex on
instruction text), toggled from Settings or the ingredients tab, stored in AsyncStorage.
Similarly, Mealie has no server-side PDF export (the web UI just uses browser print) — recipe PDF
export is generated on-device with `expo-print` + shared via `expo-sharing`.

---

## Security

Full audit done 2026-07-09 (see Build Status part 8). Summary of what to keep in mind going forward:

- **Saved account passwords** (`SavedAccount[]` in `mealieApi.ts`, the login screen's multi-account
  quick-switch) live in `expo-secure-store`, not AsyncStorage — this was a real plaintext-password
  bug, fixed. If you ever add a new field to `SavedAccount` or a similar "remember this for
  autofill" feature anywhere else, it needs to go through SecureStore too, not AsyncStorage.
  AsyncStorage is fine for non-secret prefs (server URL, unit system, welcome-seen flag) — it's
  specifically credentials/tokens that need the encrypted store.
- **`android.blockedPermissions`** in `app.json` strips `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW`,
  which Expo's default prebuild template includes but this app never uses. `READ_EXTERNAL_STORAGE`/
  `WRITE_EXTERNAL_STORAGE` are still present and legitimately needed by `expo-image-picker`
  (camera roll picking) — don't block those without confirming photo picking still works on
  older (pre-scoped-storage) Android versions first.
- **`usesCleartextTraffic: true`** (via `expo-build-properties`) is intentionally broad, not
  scoped to a specific host — this app needs to support arbitrary self-hosted servers, many of
  which run on plain `http://` over a home LAN. This is a known, accepted, and README-documented
  tradeoff, not an oversight — don't "fix" it by adding a Network Security Config without
  discussing with the user first, since it could break connectivity to legitimate HTTP-only
  servers.
- If you add any new HTML-building code (like the PDF export's `buildRecipePdfHtml`), run
  user/server-controlled text through `escapeHtml()` before interpolating — the existing PDF
  builder does this correctly for every field; match that pattern. (Mealie's Nov 2026 advisory
  GHSA-h73g-85mv-f42f is stored HTML injection in recipe fields — exactly the input this protects
  against. The app renders recipe text as plain `<Text>` everywhere else, so it's not exposed.)
- **Don't pass server-controlled URLs straight to `Linking.openURL`** — restrict to `http(s)`.
  Recipe fields like `orgURL` are editable by any group member and filled in by scrapers;
  `openURL` will hand any scheme (`intent:`, `tel:`, other apps' deep links) to the OS. Same rule
  for the OIDC `authorization_endpoint` (`nativeOidc.ts` checks it).
- **Session handling (v1.9.1)**: launch only clears saved credentials on a real `401`; previously
  any failure (offline, away from a LAN-only server) wiped the token and forced a re-login.
- **Mealie security releases reviewed 2026-12-14 (v3.25–v3.33)**: v3.31.0 fixed ~20 advisories
  (cross-group/household IDOR, private-recipe disclosure, comment injection), v3.33.0 replaced
  `orjson` (critical CVEs). All server-side — nothing for the app to patch, but it's worth telling
  users to update their server. v3.31.0 also dropped `cookTime` from responses (moved into
  `performTime`); the app already prefers `performTime`, so no change needed.

---

## Build Commands

```powershell
# Confirm phone is connected
adb devices

# Install dependencies (first time)
cd path/to/mealie-go
npm install
npx expo prebuild   ← only needed first time or when adding native packages

# Build release APK
cd path/to/mealie-go/android
.\gradlew assembleRelease
adb -s YOUR_DEVICE_SERIAL install -r app\build\outputs\apk\release\app-release.apk
```

**DO NOT use `npx expo run:android`** — registers phantom emulator-5562.
**DO NOT run `npx expo prebuild`** unless a new native package was just added.
When adding a native package, use `npx expo install <pkg>` (picks the SDK-57-compatible version)
then `npx expo prebuild --platform android` — this regenerates `android/` from `app.json` +
`assets/`, including the app icon, so it's safe to re-run after fixing icon assets too.

**Gotcha (bit us 2026-07-09): run `npx expo install --check` after ANY `npm install`.**
A package already in `package.json` (expo-image-picker) had drifted to a version incompatible
with the installed Expo SDK — its native module used an old config schema the current autolinking
no longer reads, so it silently failed to link and crashed on first JS access with
`Cannot find native module 'Exponent...'`. `npx expo install --fix` resolves this; always verify
with `--check` before assuming a crash after adding/updating packages is something else.

**Gotcha: `android.usesCleartextTraffic` in app.json stopped being auto-applied** (needed for
`http://` self-hosted servers — Android 9+/API 28+ blocks cleartext by default). Newer Expo
tooling dropped support for that bare top-level key; it's now set via the `expo-build-properties`
plugin instead (see `app.json`'s plugins array: `["expo-build-properties", {"android": {"usesCleartextTraffic": true}}]`).
If login ever starts failing with a generic network error again, check
`android/app/src/main/AndroidManifest.xml` for `android:usesCleartextTraffic="true"` on the
`<application>` tag after a prebuild — if it's missing, this is why.

**Gotcha (bit us 2026-07-22, SDK 57 upgrade): `babel.config.js` references `'babel-preset-expo'`
by name, but a fresh `npm install` may only install it nested inside `node_modules/expo/`, never
hoisted to the project root — `npm ls babel-preset-expo` will show it present, but Metro's bundler
still fails with `Cannot find module 'babel-preset-expo'` (buried inside a confusing
`TypeError: Cannot read properties of undefined (reading 'transformFile')` at the top of the
stack — the real error is further down under `code: 'MODULE_NOT_FOUND'`). Fix: add
`babel-preset-expo` as an explicit devDependency (pinned to match the installed `expo` SDK version)
so npm hoists it to root. If Android bundling ever fails with that `transformFile` error again,
check this first, and check `npm ls babel-preset-expo` for a nested-only install.**

**Gotcha (bit us 2026-07-22, SDK 57 upgrade): Gradle release builds may OOM during dexing**
(`:app:mergeExtDexRelease` / `:app:writeReleaseSigningConfigVersions` failing with
`OutOfMemoryError: Metaspace`) — newer AGP/D8/Kotlin toolchains need more heap than the RN/Expo
template's default (`-Xmx2048m -XX:MaxMetaspaceSize=512m` in `android/gradle.properties`). Fixed
via `plugins/withGradleMemory.js` (bumps to `-Xmx4096m -XX:MaxMetaspaceSize=1024m`, using
`@expo/config-plugins`' `withGradleProperties` mod), registered in `app.json`'s plugins array —
same "survive `expo prebuild --clean`" reasoning as `withReleaseSigning.js`. If this OOM recurs,
bump the values in that plugin file, not `android/gradle.properties` directly (any direct edit
there is wiped on the next prebuild).

**Gotcha (Windows-specific), ROOT-CAUSED 2026-07-24 — `EBUSY: resource busy or locked, rmdir
'...\android'` on `expo prebuild`.** This recurred repeatedly during the SDK 57 upgrade and
every session since, and had only ever been worked around per-incident (scratch-path rebuild at
`C:/mgo-build`, `cmd /c rd /q`, waiting and retrying) — none of those were the actual fix, they
just dodged it. Actually root-caused this time using Sysinternals `handle64.exe`
(`https://live.sysinternals.com/handle64.exe` — not installed by default, download it) to see
which process literally holds an open handle on the `android` directory:

```powershell
.\handle64.exe -accepteula -u "C:\path\to\mealiego\android"
```

**Two confirmed, independent causes, both need clearing before `expo prebuild --platform android`
(especially `--clean`) will reliably succeed:**

1. **`adb.exe` (the background ADB server, port 5037) holds an open handle directly on `android/`
   after any `adb install`/`adb logcat`/etc. that touched a file inside it** (e.g. installing
   `android/app/build/outputs/apk/release/app-release.apk`) — confirmed directly via `handle64`,
   and it does **not** self-release; it stays open indefinitely until the server is restarted.
   Fix: `adb kill-server` before prebuild. Cheap — the next `adb` command auto-restarts the server
   and rediscovers the still-plugged-in device with no need to physically unplug/replug.
2. **The Gradle daemon (and its Kotlin compile daemon) holds an open handle on `android/` after
   any Gradle build**, by design — daemons stay warm for hours to speed up the next build.
   Confirmed via `handle64` + `Get-CimInstance Win32_Process` to identify the exact PIDs. Fix:
   `./gradlew --stop` before prebuild (releases within a couple seconds — `--stop` returns before
   the daemon process has fully exited, so a truly instant follow-up delete can still race it; in
   practice the small delay from restarting adb first is enough of a buffer).

**A third, minor contributor**: a shell whose current working directory is *inside* `android/`
holds it too (ordinary Windows semantics, nothing exotic) — confirmed by accident while
diagnosing, from this app's own `cd .../android && ./gradlew ...` command pattern used earlier in
this file's Build Commands section. These are short-lived and self-clear within seconds once the
command finishes, but avoid `cd`-ing into `android/` at all when possible (invoke `gradlew` via
`-p <path>` or a full path from outside instead) so this can't stack with the two real causes
above and tip a close race into a real failure.

**The reliable pre-prebuild sequence, in order:**
```powershell
adb kill-server
android\gradlew.bat -p android --stop
npx expo prebuild --platform android
```
Windows Defender scanning a freshly-written APK (the original, narrower theory this gotcha used to
describe) is a real but separate and much smaller phenomenon — it only ever affected a single
just-written file for a few seconds, never explained a whole-directory lock persisting for
minutes, and turned out not to be what was actually happening in any of the repeated incidents
this session. If the sequence above ever stops being sufficient, reach for `handle64.exe` again
rather than guessing at a new theory — it gives a direct, confirmed answer in seconds.

Other commands:
```powershell
npx expo start        # dev server
npx tsc --noEmit      # type check
```

---

## Viewing and saving files (image viewer, save-to-device)

Added 2026-08-27 after Ken asked whether attachments and the header image could be viewed without
downloading them. Both were worse than "requires a download":
- The recipe hero image had **no tap handler at all**, and renders `resizeMode="cover"` — so the
  full, uncropped image was not visible anywhere in the app, at any size.
- Attachments called `Linking.openURL(recipeAssetUrl(...))`, handing a **bare URL with no
  Authorization header** to the OS. Mealie's media endpoints are Bearer-authenticated (that's why
  `recipeImageSource()` returns `{ uri, headers }` and why the PDF export base64-inlines the image),
  so this only worked if the phone's browser happened to hold a Mealie session cookie. Fragile by
  construction, not merely inconvenient.

`components/ImageViewerModal.tsx` — full-screen viewer, `resizeMode="contain"`, tap to dismiss, with
a ✕ and a save button in a toolbar that adds `useSafeAreaInsets().top` by hand (it sits against the
physical top edge under edge-to-edge). It takes the same `{ uri, headers }` shape used everywhere
else for Mealie media, which is what fixes the auth problem for images. Wired to the hero image and
to image attachments; PDFs/documents still go out via `Linking.openURL`, since nothing here can
render them — **that auth fragility remains for non-image attachments** and is the obvious next fix
if anyone reports it. No pinch-to-zoom: RN's built-in `ScrollView` zoom is iOS-only, and doing it on
Android means either hand-rolled gesture code or adding `react-native-reanimated`, which this project
deliberately doesn't use. Ken chose to skip it.

**Loading state must be derived from the URI, not reset on open.** The first version set
`loading = true` in the modal's `onShow`, which deadlocked the spinner **only for the hero image**:
it's already in RN's image cache (it's rendered on the screen behind the modal), so it fired
`onLoadEnd` *before* `onShow` ran, and `onShow` then re-armed a spinner nothing would ever clear.
Attachments hid the bug entirely because they've never been rendered before, so they always load
after `onShow`. Now tracked as `loadedUri`/`failedUri` compared against the current image's URI,
which has no ordering assumption and resets itself when a different image is opened. Watch for this
pattern anywhere a modal shows a possibly-cached image.

`lib/saveFile.ts` — `promptSaveOrShare()`, used by both the PDF export and the viewer's save button.
**A share sheet is not a download**, which is what Ken pointed out about PDF export. On Android it
offers a real save via the **Storage Access Framework**: the system folder picker, then a file
written into the chosen directory. SAF needs no storage permission (granting access to the folder is
the permission) and **derives the file extension from the mime type**, appending it itself — so pass
a base name with the extension stripped, or you get `recipe.pdf.pdf`. On iOS there's no user-visible
filesystem, so the share sheet ("Save to Files") stays the only sensible answer and no choice is
offered; the helper returns which action actually happened so the confirmation never claims "saved"
after a share. Cancelling the folder picker is a no, not an error — no alert.

## R8 / code shrinking (enabled 2026-08-26, **NOT yet cleared for release**)

Turned on after Google Play's "App is not optimized" recommendation on the v1.7.0 bundle. Enabled
through `expo-build-properties` in `app.json` (NOT by editing `android/app/build.gradle`, which
`expo prebuild` regenerates):

```json
["expo-build-properties", {"android": {
  "usesCleartextTraffic": true,
  "enableMinifyInReleaseBuilds": true,
  "enableShrinkResourcesInReleaseBuilds": true
}}]
```

**Property-name trap — check this first if R8 ever appears to do nothing.** The widely-copied name
is `enableProguardInReleaseBuilds`, which is **deprecated** in the installed `expo-build-properties`;
it only aliases the current `enableMinifyInReleaseBuilds` when that one is unset. The generated
`android/app/build.gradle` reads `android.enableMinifyInReleaseBuilds` from `gradle.properties`, so
the old name silently no-ops on some combinations. Verify after any prebuild with:
`grep enableMinifyInReleaseBuilds android/gradle.properties` — it must print `=true`.

**Custom keep rules go in `extraProguardRules`** (an `expo-build-properties` android option), NOT in
`android/app/proguard-rules.pro` directly — prebuild regenerates that file from the template and
would wipe them. None are currently needed; the only Java/Kotlin in this project is the generated
`MainActivity`/`MainApplication`.

**Scope of the risk: R8 only rewrites Java/Kotlin bytecode.** The entire app — every screen, the API
client, i18n, sorting — is JavaScript in the Hermes bundle and is untouched. Breakage can only come
from native module registration or reflection, which is why the test list below is all
native-module-backed features and not app logic.

**Result**: release APK 78 MB → 73 MB (~6%). Modest because most of the APK is native `.so`
libraries (Hermes, RN core), which R8 doesn't touch. A `mapping.txt` is produced at
`android/app/build/outputs/mapping/release/` and is bundled into the AAB automatically, so Play
Console deobfuscates crash reports without a manual upload.

**Reading `usage.txt` (what R8 deleted) — don't panic at the class names.** It listed 275 removed
classes under `com.facebook.react.*`/`expo.*`, but most are **legacy-architecture** classes
(`NativeViewHierarchyManager`, `UIViewOperationQueue`, `ShadowNodeRegistry`) that are genuinely dead
because this app runs the New Architecture (`newArchEnabled=true`). Likewise the `splashscreen`
entries are `R$attr`/`R$dimen` **integer constants**, not the drawables — R8 strips those because
they get inlined, and `withSplashIconBackground.js` sets its attributes by name in `styles.xml`,
resolved at resource-compile time rather than through the R class. `RNCSafeAreaViewManagerDelegate`
and `ActivityIndicatorViewManagerDelegate` were also removed, which looked alarming but is correct:
those serve the old Paper path, and both safe-area insets and spinners were confirmed working
on-device afterwards.

### R8 release verification — complete
Build success proves nothing here; R8 failures surface at runtime as
`ClassNotFoundException`/`NoSuchMethodError` when a native module initialises, so every
native-module-backed feature needed exercising by hand. Verified on-device 2026-08-26/27
(Android 13, `R5CN20KJXDL`):
- [x] Cold launch, module registration, full recipe list render, auth-headered recipe images
- [x] Safe-area insets correct (tab bar clear of the system nav bar)
- [x] Loading spinner / pull-to-refresh (`ActivityIndicator`)
- [x] Splash screen on cold start

- [x] **Recipe image upload** (`expo-image-picker` + the multipart `FormData` path) — the highest-risk
      item, being the same path that broke in the SDK 57 upgrade. Confirmed working 2026-08-27.
- [x] **PDF export** (`expo-print`, plus the new save-to-device path)
- [x] **Language switch in Settings** (`expo-localization`)

- [x] **Attachment upload** (`expo-document-picker`) — partially, and the part that matters. Ken
      opened the picker from "+ Add" but didn't complete an upload. That still clears the
      R8-sensitive half: the picker launching *is* the native module registering and
      `getDocumentAsync` resolving, which is exactly what R8 could have stripped — it would have
      thrown rather than opened. The upload that follows is `requestMultipart` → `fetch` + FormData,
      pure JavaScript that R8 never touches, and it's the *same function* `updateRecipeImage` uses,
      which was separately confirmed working.

**Conclusion: R8 is verified for release.** Every native module this app depends on has been
exercised on-device under R8.

Not an R8 question, but still never exercised end-to-end in any recent build: a complete attachment
upload. The one untested detail there is that `expo-document-picker` hands back a `content://` URI on
Android where `expo-image-picker` gives `file://`, and RN's FormData treats those slightly
differently — behaviour identical with or without R8, and shipping since v1.1.0. If attachment
upload is ever reported broken, look there, not at ProGuard rules.

If one fails, the fix is a targeted `-keep` rule added via `extraProguardRules`; logcat will name
the stripped class directly. If R8 has to be abandoned, revert the two `app.json` properties — the
build works fine without them.

## Expo SDK Upgrades

### SDK 53 → 57 (2026-07-22) — Google Play `targetSdkVersion` requirement
Google Play emailed: apps must target Android 16 (API 36) or newer by **2026-08-30**, or updates
get blocked. Was on Expo SDK 53 (RN 0.79, target API 35, versionCode 21). Asked Ken whether to
upgrade to the minimum-compliant SDK 54 or jump straight to latest (SDK 57 at the time); he chose
**jump to latest**, accepting the larger diff.

**Confirmed non-issues before starting** (checked the actual codebase, not assumed): no
`react-native-reanimated` usage (SDK 55's Reanimated v4/New-Architecture-only requirement doesn't
apply), no `@expo/vector-icons` usage (SDK 56's deprecation doesn't apply — this app uses emoji/
Unicode glyphs for icons throughout), no `expo-router` installed (SDK 56's "expo-router no longer
depends on react-navigation" breaking change doesn't apply — this app uses React Navigation v7
directly), New Architecture already enabled (`newArchEnabled=true`, satisfies SDK 55's Legacy
Architecture removal), Node 24.16.0 already satisfies every version floor through SDK 57.

**What actually changed:**
- `react-native` 0.79.6 → 0.86.0, `react` 19.0.0 → 19.2.3, `expo` ~53.0.0 → ~57.0.8, TypeScript
  ~5.8 → ~6.0.3, all `expo-*` packages bumped to their SDK 57 releases.
- `app.json`'s top-level `splash` key was removed — SDK 57's config schema rejects it
  (`expo-doctor` catches this: "should NOT have additional property 'splash'"). Migrated to the
  `expo-splash-screen` config plugin instead (same `image`/`resizeMode`/`backgroundColor` fields,
  just nested under `plugins`).
- `metro.config.js` **did not exist** in this project before this upgrade and was needed — SDK 57's
  Metro tree-shaking serializer (`treeShakeSerializerPlugin.js`) crashes without one. Added the
  standard `getDefaultConfig(__dirname)` boilerplate.
- `babel-preset-expo` had to be added as an explicit devDependency (see the Build Commands gotcha
  above) — previously relied on npm hoisting a transitive copy, which stopped happening on a fresh
  install under the new dependency graph.
- Two new custom config plugins: `plugins/withGradleMemory.js` (Gradle Metaspace OOM fix, see
  Build Commands gotcha above) alongside the pre-existing `plugins/withReleaseSigning.js`.
- Confirmed via `aapt2 dump badging` on the built APK: `targetSdkVersion:'36'`,
  `compileSdkVersion='36'`. Bumped to `1.6.1`/versionCode `22`.

**Follow-up (2026-07-22, same day) — confirmed and fixed the `expo/fetch` risk before Ken ever
installed v1.6.1.** Asked to double-check against Mealie's docs/this app's own API code before
installing; that review turned up a **real, confirmed regression**, not just a theoretical one:
this app has three multipart upload call sites (`updateRecipeImage`, `uploadRecipeAsset`,
`createRecipeFromImages` in `mealieApi.ts`) that all build `FormData` using the classic React
Native `{ uri, name, type }` object pattern — and multiple independent reports
([expo/expo#33134](https://github.com/expo/expo/issues/33134)) confirm this exact pattern throws
`Unsupported FormDataPart implementation` under `expo/fetch` starting SDK 56, which is now this
app's default global `fetch`. **Fixed by adding a tracked `.env` file at the project root
containing `EXPO_PUBLIC_USE_RN_FETCH=1`** — this restores React Native's built-in fetch as global
(what this entire app was always built and tested against), rather than migrating 3 call sites to
a newer, still-churning `expo-file-system` File-object API with its own reported device-vs-
simulator inconsistencies in the same GitHub thread. Verified the fix actually took effect two
ways: (1) `npx expo export --dev` produces a readable (non-Hermes) bundle, and grepping it for
`useRnFetch` shows `var useRnFetch = true || false;` — confirming Metro's static env-var inlining
correctly disabled the `installGlobal('fetch', ...)` branch that installs `expo/fetch`; (2) the
release APK's compiled Hermes bundle still contains `XMLHttpRequest` (RN's fetch is built on top of
it) and does NOT contain `Unsupported FormDataPart` or `WinterCG` strings. Re-bumped to
`1.6.2`/versionCode `23` — **this is the version that should actually be installed**, not v1.6.1
(that GitHub release is still up, but its own release notes already flagged this exact risk as
unverified — v1.6.2 is the fix for it, don't reuse v1.6.1's APK).
- **Important**: `.env` is normally gitignored project-wide (see `.gitignore`) since `.env` files
  usually hold secrets. This project's tracked `.env` is a deliberate, narrow exception — it holds
  no secret, only this one `EXPO_PUBLIC_*` build flag (which is non-secret by definition; anything
  `EXPO_PUBLIC_` gets inlined into the public JS bundle regardless). `.gitignore` now excludes
  `.env.local` instead for any future actual secret, following the common `.env`/`.env.local`
  convention. Don't re-add `.env` to `.gitignore` without moving this flag somewhere else first, or
  every future prebuild will silently lose the fetch fix.

**Edge-to-edge risk — confirmed via real device testing 2026-07-22, fixed in v1.6.8 (see the
dedicated section below for full detail).** Starting with SDK 54/55, Android edge-to-edge
rendering is mandatory and cannot be disabled. The bottom tab bar was genuinely unreachable behind
the system nav bar, and the splash screen showed white corners around the rounded icon — both real
bugs, not just theoretical risk. Root causes and fixes are documented in "Edge-to-edge fallout
(v1.6.8)" below. The 9 screens using hardcoded `paddingTop: 56` were NOT found to be visibly broken
on the test device — only the bottom-anchored elements (tab bar + a few absolute-positioned bottom
buttons) were affected. Don't assume the top-padding screens are fine on every device, but they're
lower priority than the bottom-anchored pattern now that that's understood.

**Second risk — confirmed and fixed same-day, see the follow-up note above**: SDK 56 made
`expo/fetch` the default `globalThis.fetch`, which doesn't support this app's multipart upload
pattern. Fixed via the tracked `.env` (`EXPO_PUBLIC_USE_RN_FETCH=1`), verified two ways (bundle
inspection). This app's `mealieApi.ts` (cleartext `http://` support, custom proxy headers,
`retryOnRedirectDowngrade`/`flipUrlScheme`) is now running on the exact same RN fetch it was always
built against — genuinely lower residual risk here than the edge-to-edge item above, which still
needs eyes on a real device.

**Not done as part of this upgrade** (deliberately, to keep the change reviewable): no attempt to
adopt any SDK 55/56 new APIs (new `expo-file-system` task-based API, Expo UI, etc.) — this was a
compliance-driven version bump, not a feature upgrade. The existing `expo-file-system` usage (an
undeclared transitive need of `expo-image-picker`'s camera capture, per the existing Package
versions note below) was left exactly as-is.

### Edge-to-edge fallout (v1.6.8) — bottom tab bar + splash screen white corners
Real device testing (2026-07-22, on `R5CN20KJXDL`) turned up two genuine bugs from the mandatory
edge-to-edge change above, plus a Windows-specific build-tooling gotcha hit while fixing them.

**Bug 1 — bottom tab bar unreachable behind the system nav bar.** Adding `SafeAreaProvider` at the
app root (`App.tsx`) did NOT fix this by itself — the real cause was `RootNavigator.tsx`'s
`MainTabs` `screenOptions.tabBarStyle`, which had a **hardcoded `height: 60, paddingBottom: 8`**.
React Navigation's Bottom Tabs normally computes its own height automatically from the real bottom
safe-area inset (true "no additional code needed" under edge-to-edge, confirmed via
[72technologies' Android 15 edge-to-edge guide](https://www.72technologies.com/blog/android-15-edge-to-edge-react-native-expo))
— but ANY explicit `height`/`paddingBottom` in `tabBarStyle` completely bypasses that automatic
sizing. Fixed by importing `useSafeAreaInsets()` in `MainTabs` and using
`height: 60 + insets.bottom` / `paddingBottom: 8 + insets.bottom`. **The same class of bug existed
in two other places** — any screen/component with a custom `position: 'absolute', bottom: ...`
element needs the same treatment; found and fixed `RecipeSuggestionsScreen`'s "Find Recipes" button
and `RecipeFilterModal`'s "Apply" button (both anchored to the actual screen/modal bottom edge, not
a small child container) and `ShoppingListDetailScreen`'s add-item bar. Checked every other
`position: 'absolute'` style in `src/` (via `grep`) — the rest are top-anchored badges/overlays or
scoped to small card/hero-image containers, not the physical screen bottom, so they didn't need
this fix. **If a new bottom-anchored custom UI element is ever added, it needs
`useSafeAreaInsets().bottom` added to its bottom offset/padding — this does NOT happen
automatically outside of React Navigation's own built-in components.**

**Follow-up (v1.6.9)**: the same bug class also shows up WITHOUT `position: 'absolute'` at all —
a plain flex-column footer that's simply the last child in a `flex: 1` `Modal` container ends up
flush against the physical screen bottom under edge-to-edge just the same, since normal flex layout
has no concept of safe areas either. Found and fixed three more instances this way: `CookModeModal`'s
Prev/Next `navBar` (reported directly by Ken after using Cook Mode on-device — buttons were still
tappable, just visually cramped against the system nav bar), `IngredientParseReviewModal`'s save
button, and `OidcLoginModal`'s manual sign-in-check button. When auditing for this bug class,
`position: 'absolute'` is NOT a reliable filter by itself — also check every `<Modal>` usage for a
trailing action button/bar that's the last element before the modal closes, regardless of how it's
positioned.

Also migrated off `expo-status-bar` (removed as a dependency) to `react-native-edge-to-edge`'s
`SystemBars` component in `App.tsx`, per
[Expo's own troubleshooting doc](https://github.com/expo/fyi/blob/main/edge-to-edge-system-bars.md):
`expo-status-bar`/`expo-navigation-bar` are documented as using deprecated APIs that "may cause
unexpected behavior" under mandatory edge-to-edge. `react-native-edge-to-edge` is now a direct
dependency; its config plugin switched the generated native theme from
`Theme.AppCompat.DayNight.NoActionBar` (with manually-set transparent status/nav bar colors) to
the library's own `Theme.EdgeToEdge`.

**Bug 2 — splash screen white corners around the rounded icon**, instead of blending into the dark
background. This took several wrong turns before landing on the real fix — worth reading if this
regresses, so the same dead ends aren't repeated:
- First attempt: added `windowSplashScreenIconBackgroundColor` via a new `withAndroidStyles` config
  plugin. **Didn't work** — turned out multiple plugins registering the same mod type
  (`withAndroidStyles`) compose in *reverse* of their app.json array order (confirmed by
  instrumenting both plugins with logging): the new plugin, listed after `expo-splash-screen`, was
  actually *executing before* it and only saw a partial/intermediate style block, which
  `expo-splash-screen`'s own plugin then fully rebuilt from scratch (filter-and-replace, not a
  merge), discarding the addition. **Fix: the plugin must be listed BEFORE `expo-splash-screen` in
  app.json's `plugins` array** so it actually runs after and sees the final style block.
- Second attempt (after fixing ordering): still didn't work. Turned out the wrong attribute name
  was used — `android:windowSplashScreenIconBackgroundColor` (with the `android:` prefix) is the
  genuine **native Android framework attribute** (API 31+, used by real devices via
  `android.window.SplashScreen`), while `windowSplashScreenIconBackgroundColor` (no prefix) is a
  **separate custom attribute** defined by the `androidx.core.splashscreen` **compat** library
  (confirmed by reading that library's actual `attrs.xml` and its oval `icon_background.xml`
  drawable directly from the Gradle cache) — used only on its pre-API-31 fallback path. **Both**
  are now set, since either could be the one that actually matters depending on the device's exact
  OS version/vendor skin.
- Third attempt: also added `android:windowBackground` to both `AppTheme` and
  `Theme.App.SplashScreen`, on the theory that AppCompat's `DayNight` base theme (which
  `Theme.EdgeToEdge` extends) might show its own light-mode default background briefly during
  window creation, independent of the splash icon's own background attribute. Real device testing
  after this attempt still showed white corners, ruling this out as the (sole) cause — kept anyway
  since it's a legitimate belt-and-suspenders fix, just not the actual bug.
- **The actual bug**: pixel-inspected the SOURCE `assets/splash.png` directly (via a small Jimp
  script — devDependency already in this project) and found it had **real, opaque, baked-in white
  padding** around a smaller rounded-square icon (corner pixels were `{r:254,g:254,b:254,a:255}` —
  fully opaque white, not transparent). This is why no amount of Android theme-attribute tinkering
  ever fixed it — the white was baked directly into the source image's pixel data, nothing to do
  with OS-level background layering at all. **Fixed by replacing `assets/splash.png` with a copy of
  `assets/icon.png`** (the app's launcher icon — already confirmed correctly full-bleed dark with
  zero transparency/padding anywhere, per the existing Assets section notes). Also bumped
  `imageWidth` in the `expo-splash-screen` plugin config from its default (100) to 200 so the icon
  displays larger. **Residual**: a very faint edge/halo is still visible around the icon on the
  test device — expo-splash-screen's own generated drawable still pads the source image with a
  transparent margin inside a larger canvas (confirmed via pixel-inspecting the generated
  `drawable-xxxhdpi/splashscreen_logo.png`, still `a:0` at its corners) regardless of source image
  content, and this residual margin is a separate, so-far-unresolved mechanism from anything fixed
  above. Ken accepted this as good enough for now (2026-07-22) — if it needs full elimination
  later, the next thing to try is pushing `imageWidth` much closer to the generated canvas's own
  native size (1152px at xxxhdpi ≈ 288dp) so there's little to no margin left for anything to
  reveal, or investigating what specifically composites into that margin at OS render time (still
  not fully identified).
- `plugins/withSplashIconBackground.js` — the surviving plugin from all of the above, sets 3 style
  items (both icon-background attribute variants + `android:windowBackground` on the splash theme)
  plus `android:windowBackground` on `AppTheme`. Must stay listed **before** `expo-splash-screen` in
  app.json's plugins array (see ordering gotcha above) — if it stops applying, check that first.

**New Build Commands gotcha hit while fixing the above**: a stuck
`android/app/build/outputs/apk/release/` directory (Windows file-lock, same class of issue as the
Defender-scan gotcha already documented, but this one didn't self-resolve even after 5+ minutes of
retries, closing all Explorer windows, and multiple different removal techniques — `rm -rf`,
`cmd /c rd /q`, PowerShell `Remove-Item`, and even a `robocopy /MIR` mirror-empty-folder trick all
failed specifically on removing the *directory itself*, even though its *contents* were freely
readable/writable/deletable the whole time — a strong sign of a lingering open directory handle
from some background process, not an actively-scanning-a-file lock). **Workaround used**: copied
the project's source files (`src/`, `assets/`, `plugins/`, `App.tsx`, `app.json`, `package.json`,
`package-lock.json`, `babel.config.js`, `metro.config.js`, `tsconfig.json`, `.env` — NOT
`node_modules`/`.git`/`android`) to a **short, drive-root-level path** (e.g. `C:/mgo-build`, not a
deeply-nested temp/scratchpad path — the first attempt at this workaround used the session's own
scratchpad directory and failed differently, with CMake/ninja errors about object file paths
exceeding Windows' 250-character limit, since React Native's native C++ modules need short build
paths on Windows), ran `npm install` + `expo prebuild --clean` + the Gradle build fresh there
(fully unaffected by whatever was locked in the real project directory), then copied the resulting
`app-release.apk`/`app-release.aab` back into the real project's conventional output paths for
consistency. **Update (2026-07-24): this exact symptom is now root-caused, not a mystery** — see
the rewritten Windows-specific `EBUSY`/stuck-directory gotcha earlier in this Build Commands
section (`adb.exe` + the Gradle daemon both independently hold a real open handle on `android/`,
confirmed directly with Sysinternals `handle64.exe`). `adb kill-server` + `./gradlew --stop`
before `expo prebuild` fixes it directly — the scratch-copy-at-a-short-path workaround described
here should no longer be needed; only fall back to it if that sequence somehow doesn't clear the
lock, and if so, re-run `handle64.exe` against the directory rather than assuming it's the same
cause again.

---

## Play Store Release Signing

`.\gradlew bundleRelease` (run from `android/`) produces the `.aab` for Play Console upload, at
`android/app/build/outputs/bundle/release/app-release.aab`.

**The upload keystore is `mealie-go-upload-key.jks` at the project root** (gitignored, `*.jks` —
never commit it). This is a Play App Signing "upload key" (Google holds the actual distribution
signing key; if this upload key is ever lost, Google has a self-service reset process since this
isn't the final signing authority — still don't lose it carelessly).

The keystore path/alias/passwords live in `plugins/withReleaseSigning.js` are NOT hardcoded —
they're picked up from **`~/.gradle/gradle.properties`** (the Windows *user-level* Gradle config,
completely outside this repo — not `android/gradle.properties`, which gets wiped every time
`expo prebuild --clean` regenerates `android/`):
```
MEALIEGO_UPLOAD_STORE_FILE=C:/Users/Ken_R/mealiego/mealie-go-upload-key.jks
MEALIEGO_UPLOAD_KEY_ALIAS=mealie-go-upload
MEALIEGO_UPLOAD_STORE_PASSWORD=<...>
MEALIEGO_UPLOAD_KEY_PASSWORD=<...>
```
**Use forward slashes in that path**, even on Windows — Java `.properties` file parsing treats
backslash as an escape character, and `\U`, `\K`, `\m` etc. aren't recognized escapes, so the
backslash (and thus the whole path) silently gets mangled. Forward slashes sidestep this and
Windows/Gradle both accept them fine. (This bit us once — the first `bundleRelease` attempt failed
with "keystore file ... not found" because the path had collapsed to garbage.)

`plugins/withReleaseSigning.js` is a config plugin (registered in `app.json`'s `plugins` array) that
patches `android/app/build.gradle` on every prebuild to add a `signingConfigs.release` block reading
those properties, and repoints `buildTypes.release.signingConfig` at it instead of
`signingConfigs.debug` — **the RN/Expo template default is to sign "release" builds with the debug
keystore**, which is not fit for a real release. Without this plugin, every `expo prebuild --clean`
would silently reset release builds back to debug-signed.

**Gotcha (diagnosed 2026-08-26): repeated `unauthorized` from the test device is a LOCKED SCREEN,
not a revoked authorization.** Ken asked why his Galaxy S20+ "keeps forgetting" the debugging
authorization despite ticking "always allow". It never forgot. Ruled out, each with evidence rather
than by guessing:
- Host key regenerating — `~/.android/adbkey` unchanged for months, a single `adb.exe` on PATH, no
  `ANDROID_SDK_HOME`/`ADB_VENDOR_KEYS` overrides pointing adb at a different key.
- Samsung Auto Blocker — requires One UI 6.0+; the device runs One UI 5.1 (`ro.build.version.oneui`
  = `50100`, Android 13).
- Android's authorization expiry — `settings get global adb_allowed_connection_time` is unset
  (framework default 7 days), which can't explain drops within a single session.
- USB mode reverting to charge-only — `persist.sys.usb.config` is `mtp,conn_gadget,adb`.

**Actual cause**: `stay_on_while_plugged_in` = `0` with `screen_off_timeout` = `60000`, i.e. the
screen locks after one minute, while a full Gradle release build takes 4+ minutes. Android will not
complete an ADB handshake against a locked screen, so any reconnect during a build lands in
`unauthorized`. The tell was `device ... not found` followed seconds later by `device` — a USB
re-enumeration, not a policy revocation.

Fix on the device: Developer options → **Stay awake**, or
`adb shell settings put global stay_on_while_plugged_in 7` (revert with `0`).
**Fix on our side: don't run `adb kill-server` reflexively.** It's only needed immediately before
`expo prebuild` (the Windows directory-lock sequence above) — running it before ordinary
`assembleRelease` + `adb install` cycles forces a fresh handshake for no reason, which is exactly
what fails against a locked screen. Use `adb reconnect` if a connection needs nudging. When a device
does show `unauthorized` after previously working, try simply unlocking the phone before assuming a
dialog needs tapping.

**Gotcha (hit 2026-08-26, and will recur every time from now on): a locally-built APK can no
longer be `adb install -r`'d over a Play Store copy.** Since the app went live on Google Play
(2026-07-17), whatever is installed from the Store is signed with **Google's** Play App Signing
key, while local builds are signed with the **upload** key — two different keys, so Android
rejects the swap:

```
INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package com.voriseklabs.mealiego
signatures do not match newer version; ignoring!
```

Confirm the origin before concluding anything is wrong with the build — the APK is fine:
```powershell
adb shell dumpsys package com.voriseklabs.mealiego | Select-String "versionName|installerPackageName"
```
`installerPackageName=com.android.vending` means it came from the Play Store; a sideloaded build
shows `null` (or the shell's package). Two ways forward, and **the first one destroys data, so ask
first rather than just running it**:
1. `adb uninstall com.voriseklabs.mealiego` then install — wipes ALL app data: the saved server URL,
   the SecureStore auth token, saved accounts/passwords, favorites, and the unit/language/
   welcome-seen preferences. Requires signing back into the Mealie server by hand afterwards.
2. Upload the AAB to a Play Console internal testing track — updates in place with no data loss,
   but needs a Play Console round-trip rather than a 20-second `adb install`.

Once a device is on a sideloaded build, subsequent local installs work normally again (both are
upload-key-signed); the mismatch only reappears after the device takes a Play Store update.

To verify a build is actually signed with the upload key (not debug) before uploading anywhere:
```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\jarsigner.exe" -verify -verbose -certs app-release.aab
```
Should show `CN=Vorisek Labs, OU=Mealie Go, O=Vorisek Labs, C=US` and "jar verified" — that's our
keystore's identity, set when it was generated. `android.versionCode` in `app.json` must increment
on every new Play Console upload (currently `1`).

---

## Assets

`assets/icon.png` and `assets/adaptive-icon.png` are the real Mealie Go branded icon (dark rounded
tile, orange phone + fork/knife glyph) — no longer Kindling placeholders. Both were regenerated
2026-07-09 to shrink the glyph to ~62% of the canvas so it isn't clipped by Android's adaptive-icon
mask (was previously full-bleed, which cropped the phone outline top/bottom on the home screen).
If regenerating again: crop to content bbox, scale to a safe fraction (~60-66%), recenter — Android's
adaptive-icon safe zone is the center 66% of the canvas, so anything larger risks clipping.

---

## Infrastructure

| Service | Notes |
|---|---|
| GitHub | github.com/Vorisek-Labs/mealie-go |
| Google Play Console | Package: `com.voriseklabs.mealiego` |
| Apple Developer | Bundle: `com.voriseklabs.mealiego` |

Publisher account credentials for the above are kept locally, not in this repo.

No Supabase, no RevenueCat, no AdMob, no Cloudflare Worker needed for this app.
The app is free, open-source feel — no subscriptions, no ads.

---

## Session Startup Checklist

1. Read this entire CLAUDE.md
2. Run `npx tsc --noEmit` to check current type errors
3. Ask the user what they want to work on today
4. Never refactor working code unless explicitly asked

## Session End Requirement (MANDATORY)

At the end of every session, commit all changes AND update the Current Build Status section below.

---

## Current Build Status

**Session (latest) — 2026-12-23**

### Session 2026-12-25 — expired sign-in and request time limits, v1.10.3
- A 401 mid-session is confirmed against `/api/users/self`, then the app signs out with a message (#9).
- `request()` gives up after 30s (90s for writes and `perPage=-1` reads). Long server-side work must pass
  `timeoutMs: 0` (URL import, ingredient parsing). Multipart uploads and SSE imports have no limit.
- versionCode 41.

### Session 2026-12-23 — collapsible attachments, v1.10.2 (issue #5 follow-up)
- The attachment list on the recipe screen has a Show attachments (N) / Hide attachments button, and
  Settings > Attachments chooses whether it starts hidden (default, Ken's call) or shown. Same pattern
  as step photos in v1.10.1, which start shown; both use `components/CollapseToggle.tsx` and `lib/collapsePrefs.ts`.
- Adding an attachment opens the list. A manual show/hide is kept when returning from another screen.
- Fixed gray or zoomed-in pictures in the recipe list, a v1.10.0 regression. Older Mealie versions made
  `tiny-original.webp` by cutting an unscaled 300x300 square from the middle of the photo, and those files
  stay on the server after an upgrade. `RecipeCard` detects that size and loads `min-original` instead.

**Session — 2026-12-14**

### Session 2026-12-14 — native SSO, refresh fix for Mealie v3.25+, security review, v1.9.1
- Trigger: a user asked for OIDC support. It already existed (v1.3.0–1.4.1), so the real question
  was why it looked missing. Reviewed every Mealie release since the last session (v3.25.0 →
  v3.33.0) against the v3.33.0 source. Found **Mealie v3.25.0 removed `GET /api/auth/refresh`**
  (now POST), which broke two things for anyone on a current server since 2026-09-02:
  1. **The WebView SSO flow could never complete** (its session probe was that GET).
  2. **Silent token refresh 405'd**, so every session died at `TOKEN_TIME` (default 48h) —
     everyone, not just SSO users.
- Added **native OIDC in the system browser** via Mealie's own native endpoints (v3.23.0+, PKCE),
  with the WebView as fallback. Admins must register `com.voriseklabs.mealiego:/oauth/callback`
  at their IdP. Full detail in SSO / OIDC login above.
- Refresh now POSTs (GET fallback on 405), is scheduled off the token's own lifetime, and skips API
  tokens. Launch no longer wipes credentials on non-401 failures.
- Security: reviewed the ~20 advisories in v3.31.0 and the orjson fix in v3.33.0. All server-side;
  app-side notes added to the Security section.
- **v1.9.0 was released to Google Play but never committed or tagged on GitHub.** Its code (AI import
  via `/create/ai/stream`, sort/filter changes, a recipe source link; versionCode 36) was found
  uncommitted in the working tree. Ken confirmed it shipped, so it's now on `master` as commit
  `ccecefd`, and this release is built on top of it as **v1.9.1 / versionCode 37**. The source-link
  button got the http(s)-only guard (`e58925b`). **Lesson: always commit and tag what goes to
  Play**, otherwise the next session can build from a tree that's behind what users have.
- **Backward compatibility (Ken: "not everyone is diligent about updating"), checked against
  Mealie's source at v2.0.0, v3.0.0 and v3.33.0:**
  - Refresh: POST, then GET on any non-401 failure. Pre-v3.25 servers 405 the POST (the GET-only API
    route and the SPA's static mount both reject it), then GET works. Only a JSON `access_token` body
    counts, because v3.25+ answers GET with a 200 HTML page.
  - Refresh timing: pre-v3.25 tokens have `exp` but no `iat`, so the app keeps the old 6h cadence,
    plus a refresh whenever under an hour is left.
  - SSO: the native routes 404 before v3.23, so `getNativeOidcConfig` returns null (any non-OK or
    non-JSON answer does too) and the button opens the WebView as before. The redirect-URI hint
    only shows on servers that have the native routes.
  - Servers v3.23+ whose admin hasn't registered the redirect URI: the provider shows an error, the
    user closes it, and the alert offers in-app sign-in. One extra step, not a dead end.
  - v1.9.0's own code: AI import falls back or reports "unsupported" on pre-v3.23 servers; URL import
    falls back to the plain route on pre-v3.13.
- Ken asked how users actually reach SSO, which led to a Connect screen rework: SSO first when the
  server has it, honouring `oidcRedirect`, re-checking after proxy headers change, and remembering
  SSO servers. Details in SSO / OIDC login above.
- **Device-tested on `R5CN20KJXDL`**: upgraded in place from the sideloaded v1.9.0 with no data loss;
  Ken's server (v3.32.0, 2,407 recipes) works with password login. Every SSO path was tested
  against a mock server (see SSO section). That testing found and fixed two bugs: a GET refresh on
  v3.25+ returns 200 HTML (so only a JSON `access_token` counts now), and the WebView reused a
  stale session cookie after sign-out (`incognito`). `expo-crypto`/`expo-web-browser` confirmed
  working under R8.
- **Not yet observed**: a real background refresh against Ken's server. It only fires past the
  token's halfway point, 24h after sign-in with his `tokenTime: 48`. Look for it next session; a
  session that's still alive after 48h is the proof.
- Added a ✕ to the saved-server dropdown to remove a server (Ken: "we need a way to remove
  servers"). Tested on-device by removing the mock server's entry: the removal persists across a
  restart, and tapping a row still selects it. Ken's phone is signed back into his own server.
- **Released v1.9.1 / versionCode 37 to GitHub** (tag `v1.9.1`, APK attached, notes also cover the
  Play-only v1.9.0). `v1.9.0` was tagged retroactively on `05805ce`, with no GitHub release since
  there's no APK of that exact build. Ken uploads the AAB to Play Console.

**Session — 2026-09-14**

### Session 2026-09-14 — URL import 524 on video URLs, v1.8.2
- Ken: importing an Instagram video failed with "error code 524"; normal web-page imports still
  worked. 524 is Cloudflare's origin-timeout, so the cause was the plain `/create/url` route sitting
  silent for 100s+ while Mealie transcribed the video. Researched Mealie's source before changing
  anything (stream route shape, event names, version introduced, how its web UI consumes it) — full
  detail in the new URL-import note under API Reference → Recipes.
- Switched URL import to `/create/url/stream` over `XMLHttpRequest`, with progress text on the
  Add Recipe screen and a fallback to the plain route for pre-v3.13.0 servers.
- Same Instagram URL imported and parsed correctly on-device (`R5CN20KJXDL`). Worth knowing: the
  recipe appears in Mealie *before* the app finishes (Mealie saves, then emits `done`), which briefly
  looked like the earlier failed attempt had created it.
- `npx tsc --noEmit` clean. No native changes, so no prebuild; `android/app/build.gradle`'s version
  was bumped in place to match `app.json`. Signature verified with `apksigner`.
- Released **v1.8.2**/versionCode `34` to GitHub; Ken uploads the AAB to Play Console.

**Session — 2026-08-27**

### Session 2026-08-27 — in-app image viewer, real save-to-device, v1.8.1 released
- Ken asked whether attachments/the header image could be viewed without downloading. Investigating
  turned up two things worse than the inconvenience he described — the hero image had no tap handler
  and is cropped (so the full image was never visible anywhere), and attachments were opened with a
  **bare unauthenticated URL**, which only worked via a browser session cookie. Both fixed; full
  detail in the new "Viewing and saving files" section above.
- Then: *"would be nice to give the option to download the pdf rather than just share it"* — fair,
  a share sheet isn't a download. Added `lib/saveFile.ts` with a real Storage Access Framework save
  on Android, and applied it to the image viewer's save button too, which had exactly the same
  mismatch (labelled download, only shared).
- **R8 verification finished at 7 of 8** across the session; only attachment *upload*
  (`expo-document-picker`) was never exercised. Called out explicitly at release time rather than
  quietly shipped — see the R8 section above.
- Released **v1.8.1**/versionCode `33` (R8 + image viewer + save-to-device) to GitHub; Ken uploads
  the AAB to Play Console.

**Session — 2026-08-26**

### Session 2026-08-26 (part 2) — v1.8.0 shipped; R8 enabled but NOT release-verified
- **v1.8.0 shipped to all three surfaces** per the standing checklist: pushed to `master`, tagged
  `v1.8.0`, GitHub Release cut with the signed APK, and the AAB uploaded to Play Console by Ken.
- **Ken's server has 1,402 recipes** (visible in the new match count) — which retroactively confirms
  the `perPage: -1` fix in part 1 was not theoretical: the old 1000-item cap had been silently
  hiding **402 recipes** from the favorites-only toggle, the prep/cook-time filters, and the
  favorites sort on his own library the whole time.
- **Triaged Play Console's three recommendations** on the v1.7.0 bundle rather than acting on all of
  them; only one was actually ours to fix:
  1. *Deprecated edge-to-edge APIs* — **not actionable**. Every frame Google listed is inside RN core
     (`StatusBarModule`, `WindowUtilKt`) or `react-native-edge-to-edge`. This app has zero
     `StatusBar` calls of its own (only `SystemBars`, migrated in v1.6.8); RN loads that module's
     constants at startup regardless. Deprecated ≠ removed, and we're already on RN 0.86. Needs an
     upstream fix; it will keep appearing on our bundles until then.
  2. *Orientation restriction* (`android:screenOrientation="portrait"`) — **real but deferred**, and
     bigger than the one-line change it looks like. Since we target SDK 36, Android 16 **already**
     ignores this on large screens, so removing it changes nothing there; the actual work is whether
     the layouts survive landscape, and 9 screens still use a hardcoded `paddingTop: 56` with no
     landscape testing ever done. Its own pass, with real device testing.
  3. *Not optimized / enable R8* — **done**, see the new R8 section above.
- **R8 is enabled and committed, but explicitly NOT cleared for release** — 4 of 8 verification items
  pass, 4 remain (image upload, PDF export, attachments, language switch). Ken deferred those
  deliberately ("not doing that tonight"). The checklist lives in the R8 section above; do not upload
  `1.8.1`/versionCode `33` to Play until it's complete.
- Also diagnosed the recurring `adb unauthorized` friction properly — see the new gotcha under Play
  Store Release Signing; the short version is that it was never a revoked authorization, and our own
  reflexive `adb kill-server` was half the cause.



### Session 2026-08-26 — recipe list sorting, v1.8.0
Ken: the recipes list only ever sorted alphabetically; wanted a sort button with more options
(recently added, favorites, ...) and the ability to reverse any of them by tapping the same option
again. Researched Mealie's actual model columns and its own web UI's sort menu before writing
anything, rather than guessing at `orderBy` values — an unresolvable column name gets a hard 400,
not a silent fallback, so guessing would have shipped a dead sort. Full detail in the new
"Recipe list sorting" subsection under the API Reference above.
- Six options: Name, Date added, Last updated, Rating, Last made, Favorites. Five are server-side;
  Favorites is client-side (no server equivalent exists) and falls back to the same full-fetch
  trick already used for the prep/cook-time filters and the "favorites only" toggle.
- Tap-again-to-reverse works exactly as asked, and matches how Mealie's own web UI behaves.
- **Put the control in a chip under the search bar, not another header icon button** — the Recipes
  header already carries five 36px buttons (~347dp of a 360dp-wide phone once the title and padding
  are counted); a sixth would have overflowed on narrow devices. The chip also shows which order is
  currently active, which a bare ⇅ icon wouldn't. It renders above the error/loading branch on both
  screens, so a sort that somehow errors can always be changed back rather than trapping the user.
- Shared by `RecipesScreen` and `CookbookDetailScreen` via `useRecipes`, so cookbook detail got the
  same sorting for free — same pattern as the shared filter pieces.
- New strings added to all 11 locale files (the `recipes.sort.*` namespace plus a new Guide tip),
  per the standing full-coverage requirement.
- **Two follow-up fixes after Ken tested on-device**, both worth reading as bug classes:
  1. *"Sorting by favorites hangs much longer than the other options."* The comparator had a
     `localeCompare` name tiebreak, so the favorites sort — the only one that can't paginate, and
     therefore runs over the FULL recipe set — did ~n log n locale-aware string comparisons
     synchronously inside a `useMemo` during render. That blocks the JS thread, which is why it
     read as a *hang* rather than a longer spinner. The tiebreak was never needed (the server
     already returns the set name-ascending, and filtering preserves that order within each group);
     `applyClientSideSort` is now an O(n) two-pass partition with zero string comparisons. Also
     memoized `displayedRecipes` in `RecipesScreen`, which was re-filtering the full set every
     render and handing `FlatList` a fresh array identity each time.
  2. *"What do you mean 1,000 recipe set? There can be many more than that."* Correct — and this
     was a **pre-existing silent-truncation bug**, not new to this feature. See the new
     "`perPage: -1`" subsection in the API Reference above; four call sites were capping
     "fetch everything" fetches at 200/1000 and quietly dropping whatever fell past the cap.
- **Third round of on-device feedback: "the filter button feels laggy now, and What Can I Make?
  takes a while — we just need to make sure every part of the app is fast, lightweight, and
  snappy."** Partly a regression from the `perPage: -1` fix above (uncapped foods list → uncapped
  chip rendering), partly pre-existing. See the new "List rendering" subsection in the API Reference
  above for both causes and both fixes — capped + searchable chip sections, and a session-level
  cache for the option lists. Resisted the temptation to "fix" this by restoring a page cap, which
  would have traded a visible slowness back for the invisible wrong-data bug just removed.
- Also added a match count next to the sort chip at Ken's request, on both the Recipes list and
  cookbook detail. It reports what MATCHES the current search/filters, not what's loaded — the
  first cut used the loaded array length, which would have read "50 recipes" after one page of a
  500-recipe match. Server `total` where the server does the filtering; client-side count where the
  app does (time buckets, favorites-only). Renamed `recipes.footerCount` → `recipes.count` across
  all 11 locales since it's no longer footer-only.
- `npx tsc --noEmit` clean. Release APK + AAB built; signature verified with `apksigner`.
- Bumped to `1.8.0`/versionCode `32` — minor, not patch: new functionality, matching convention.
- Installed on Ken's device (`R5CN20KJXDL`) via `adb install` and confirmed a clean launch via
  logcat (no FATAL/AndroidRuntime exceptions). **Hit `INSTALL_FAILED_UPDATE_INCOMPATIBLE` first** —
  see the new Play-signed-vs-upload-key gotcha under Play Store Release Signing below; Ken chose to
  uninstall and sideload, accepting the app-data wipe and re-login.
- **Hands-on tested and signed off by Ken** across four install/feedback rounds this session (sort
  options + reverse behavior, the match count, and the filter/suggestions performance work): "the
  app looks and feels good now." Not separately verified: the non-English locale strings added this
  session, consistent with every other translation batch in this project.
- Incidental confirmation: the 2026-07-24 pre-prebuild sequence (`adb kill-server` +
  `gradlew -p android --stop`) worked first try on a full `expo prebuild --platform android`,
  including the `android` directory clear that used to be where EBUSY hit. No lock issues at all
  this session.

**Session — 2026-07-24**

### Session 2026-07-24 (part 2) — root-caused the recurring `expo prebuild` EBUSY lock
Ken pushed back on the previous session's "here's another scratch-build workaround" pattern:
"that's causing things to take too long... we gotta track it down and prevent it from happening
in the first place. It worked fine for weeks without issues." Fair — every prior session had only
ever worked around this, never actually found the cause. Downloaded Sysinternals `handle64.exe`
(not installed by default) and used it directly against the locked `android/` directory instead of
guessing again, which gave a real, immediate, confirmed answer instead of another theory:
- **`adb.exe`** (the background ADB server) holds a real open handle directly on `android/` after
  any `adb install`/`adb logcat`/etc. touches a file inside it, and does not release it on its own.
  Every session in this recent cluster has been installing/testing builds via `adb` far more
  tightly interleaved with `expo prebuild` reruns than earlier "weeks without issues" sessions
  did — explaining why this only started showing up now, not a regression in Expo/Gradle/Windows
  itself.
- **The Gradle daemon** (+ its Kotlin compile daemon) independently holds its own open handle on
  `android/` after any build, by design (daemons stay warm for hours). Confirmed the same way.
- A minor third contributor: a shell `cd`'d into `android/` holds it too (ordinary Windows
  semantics) — self-clears within seconds, but avoid `cd`-ing into `android/` at all as cheap
  insurance against stacking with the two real causes above.
- Fix, confirmed working end-to-end repeatedly: `adb kill-server` + `./gradlew --stop` (via
  `-p android`, not `cd`) immediately before `expo prebuild --platform android`. No more scratch-path
  rebuilds needed going forward — full detail moved into the Build Commands gotcha itself (rewrote
  it in place rather than leaving the old, now-superseded Windows-Defender-scan theory as the
  primary explanation; that theory was real for the single-freshly-written-APK-file case but never
  actually explained the whole-directory lock this session was chasing).
- Also reverted a speculative `org.gradle.vfs.watch=false` change made mid-investigation, before
  `handle64` gave a real answer — not needed once the actual causes were confirmed, and would have
  been a confusing unexplained diff to leave in `plugins/withGradleMemory.js` otherwise.
- No app code changed this part of the session — purely a tooling/workflow fix, verified by
  successfully re-running `expo prebuild --platform android` against the real project multiple
  times in a row with the new sequence, including immediately after a full `assembleRelease`.

### Session 2026-07-24 — recipe↔shopping-list association + multi-week meal plan import, v1.7.0
Ken noticed the shopping list showed ingredients with no indication of which recipes/meals
contributed them, and asked whether Mealie even tracks that association before proposing a
feature. Researched Mealie's actual schema/routes source (`group_shopping_list.py`,
`controller_shopping_lists.py`, v3.21.0) rather than guessing — confirmed the association is
real and server-tracked at both the list level (`recipeReferences` on the list itself) and the
per-item level (`recipeReferences` on each `ShoppingListItemOut`), plus a genuine non-deprecated
removal endpoint (`POST .../lists/{id}/recipe/{recipeId}/delete`). Full detail in the new API
Reference notes under Shopping Lists above.
- Added a "Recipes on this list" chip row to `ShoppingListDetailScreen`: tap a chip to filter the
  item list (both checked/unchecked) to just that recipe's ingredients, tap again (or a "show all
  items" link while filtered) to clear; tap the chip's ✕ to remove that recipe and its ingredients
  via the new endpoint, with a confirm Alert. New types `ShoppingListRecipeRef`/
  `ShoppingListItemRecipeRef` in `types/index.ts`, new `api.removeRecipeFromShoppingList()`, new
  `removeRecipe()` in `useShoppingLists.ts`.
- Separately, Ken pointed out "From Meal Plan" only ever adds the current week — confirmed
  Mealie's meal-plan endpoint already takes an arbitrary date range server-side, so this was a
  pure client-side gap. Replaced the old immediate "add this week" action with a week-picker modal
  (6 weeks back through 6 weeks forward, multi-select, current week pre-checked); selected weeks'
  recipes are unioned (no duplicate adds if a recipe spans two selected weeks) and added in one
  bulk call. `generateFromMealPlan` replaced by `addFromMealPlanWeeks(weeks)` in
  `useShoppingLists.ts`.
- All new UI strings added to all 11 locale files (not just English) — matches this project's
  standing full-coverage requirement, not a "translate later" shortcut.
- `npx tsc --noEmit` clean throughout.
- **Hit the recurring Windows stuck-directory bug again** (`android/` wouldn't fully delete via
  `expo prebuild`, `rm -rf`, or `cmd /c rd /q`) — this time traced one layer further than before:
  a leftover Gradle daemon + its Kotlin compile daemon + a Gradle worker process (found via
  `Get-CimInstance Win32_Process` on the suspect `java.exe` PIDs) were holding the lock. Killing
  those three processes let a plain PowerShell `Remove-Item -Recurse -Force` succeed once (for the
  first version-bump rebuild), but the SAME lock reappeared on the very next `expo prebuild` a few
  minutes later even with no obviously-relevant process running — so this still isn't fully
  root-caused, just: (1) always try killing any `java.exe` running from `.gradle/jdks/...` or
  Android Studio's `jbr` bin first (`Get-CimInstance Win32_Process -Filter "ProcessId=..."` to
  confirm what a candidate PID actually is before killing it), and (2) if that doesn't clear it,
  fall back to the already-documented scratch-build-at-a-short-path workaround (`C:/mgo-build` this
  time) rather than burning more time on removal attempts. Both the APK and AAB for this release
  were ultimately built there and copied back into the project's conventional
  `android/app/build/outputs/...` paths.
- Verified release signature via `apksigner verify --print-certs` (`jarsigner` gives a false
  "unsigned" negative on v2/v3-only signatures — always use `apksigner`, already documented but
  re-confirmed here): `CN=Vorisek Labs, OU=Mealie Go, O=Vorisek Labs, C=US`.
- Bumped to `1.7.0`/versionCode `31` — a minor bump (not a patch) since this is genuinely new
  functionality, not a bugfix, matching the project's versioning convention so far.
- Tested live on Ken's connected device (`R5CN20KJXDL`) via direct `adb install` at each step —
  clean launch, no FATAL/AndroidRuntime errors in logcat, both new features confirmed working by
  Ken directly (recipe chips/filter/remove, and the meal-plan week picker) before this release was
  cut.

### Session 2026-07-22 (part 4) — fixed real device-testing bugs from the SDK 57 upgrade, v1.6.8
Ken tested v1.6.1 directly on his phone (installed live via `adb install` mid-session — the phone
was plugged in and this was done in-conversation, not deferred to "needs device testing" for once).
Found two real, concrete bugs from the mandatory edge-to-edge change, not just theoretical risk:
the bottom tab bar was unreachable behind the system nav bar, and the splash screen showed white
corners around the rounded logo instead of blending into the dark background. Both are now fixed
in v1.6.8 — full technical detail, including two earlier wrong-turn fix attempts for the splash
issue and exactly why each one didn't work, is in the new "Edge-to-edge fallout (v1.6.8)"
subsection under Expo SDK Upgrades above; read that before touching splash/edge-to-edge config
again, since it saves re-discovering the same dead ends.
- Root cause of the tab bar bug: a hardcoded `tabBarStyle.height`/`paddingBottom` in
  `RootNavigator.tsx` that bypassed React Navigation's own automatic safe-area-aware sizing —
  `SafeAreaProvider` alone (added earlier in this session) wasn't sufficient, which is why the bug
  persisted through an earlier fix attempt.
- Root cause of the splash bug: the SOURCE `assets/splash.png` asset itself had real, opaque white
  padding baked around a smaller icon (confirmed via direct pixel inspection with Jimp) — nothing to
  do with Android theme configuration at all, despite two earlier attempts at exactly that.
  Replaced with a copy of `assets/icon.png` (already confirmed full-bleed dark, zero transparency).
  A faint residual edge/halo remains (a separate, unidentified mechanism — expo-splash-screen's own
  generated drawable still pads with transparent margin regardless of source image) — Ken accepted
  this as good enough for now rather than continuing to chase it same-session.
- Hit a genuinely stuck Windows file lock on `android/app/build/outputs/apk/release/` that didn't
  resolve even after 5+ minutes of retries and closing all Explorer windows — worse than the
  already-documented Defender-scan gotcha. Worked around by building in a fresh scratch copy of the
  project at a short, drive-root path (`C:/mgo-build` — NOT the session's own deeply-nested
  scratchpad path, which failed differently via Windows' 250-character path limit breaking the
  native C++ build), then copying the resulting APK/AAB back into the real project's conventional
  output paths. The real project's `android/` directory itself is still in a partially-cleared
  state as of this writing — harmless since it's gitignored/regenerated by prebuild, but a future
  `expo prebuild --clean` there may hit the same stuck-directory error again until a reboot clears
  whatever process is holding the handle.
- All fixes verified via direct `adb install` to Ken's connected phone + logcat crash check
  (clean launch, no FATAL exceptions) each iteration, not just build-success — this is the first
  session-in-progress live device testing pass for any of the SDK 57 upgrade work.
- Bumped through `1.6.2` (expo/fetch multipart fix, same day) up to `1.6.8` across this debugging
  session; see git tags for the intermediate versions if bisecting is ever needed. v1.6.1 through
  v1.6.7's GitHub releases are still up for history but should not be installed — v1.6.8 is the one
  to use.

### Session 2026-07-22 — Expo SDK 53 → 57 upgrade for Google Play API 36 requirement, v1.6.1
Google Play emailed that the app must target Android 16 (API 36) by 2026-08-30 or updates get
blocked (was on API 35 via Expo SDK 53). Ken chose to jump straight to the latest SDK (57) rather
than the minimum-compliant SDK 54, accepting a larger diff. Full detail — what changed, what was
confirmed as a non-issue before starting, and the two real unverified risks (mandatory Android
edge-to-edge with zero existing safe-area handling in this app, and SDK 56's `expo/fetch` becoming
the default fetch implementation) — is in the new **Expo SDK Upgrades** section above; read that
before touching Expo/RN versions again.
- Hit and fixed three distinct build-breaking issues along the way, all now documented as Build
  Commands gotchas: `babel-preset-expo` not hoisting to root (Metro bundling failure disguised as
  a confusing `transformFile` TypeError), a missing `metro.config.js` (didn't exist before, SDK 57
  needs one), and a Gradle Metaspace OOM during dexing (fixed persistently via a new
  `plugins/withGradleMemory.js` config plugin, same pattern as `withReleaseSigning.js`).
- Also hit a Windows-specific transient file lock (Defender scanning the freshly-built APK) that
  blocked `rm -rf android` a few times — resolved itself / worked around with `cmd /c rd /q`, not a
  real bug, documented as a gotcha so it doesn't cause confusion again.
- `app.json`'s `splash` key migrated to the `expo-splash-screen` config plugin (SDK 57's schema
  rejects the old top-level key — caught via `expo-doctor`, not just tsc).
- Confirmed via `aapt2 dump badging` on the actual built APK: `targetSdkVersion:'36'`,
  `compileSdkVersion='36'` — verified the fix actually did what Google asked, not just "should
  work." `npx tsc --noEmit` and `npx expo-doctor@latest` (20/20 checks) both clean. Verified release
  signature unchanged (`CN=Vorisek Labs, OU=Mealie Go`) via `apksigner verify --print-certs`.
- Bumped to `1.6.1`/versionCode `22` — a patch bump, not a feature release; this is a compliance/
  infrastructure change with no new user-facing functionality (aside from the edge-to-edge risk
  below, which is a potential regression to watch for, not a feature).

### Session 2026-07-22 (same day, follow-up) — caught + fixed a real multipart-upload regression before install, v1.6.2
Before installing v1.6.1, Ken asked to double-check against Mealie's docs/this app's own API code
first. That review found a **confirmed** issue, not a theoretical one: this app's 3 multipart
upload call sites (`updateRecipeImage`, `uploadRecipeAsset`, `createRecipeFromImages`) all use the
classic RN `{ uri, name, type }` FormData pattern, which multiple independent reports
([expo/expo#33134](https://github.com/expo/expo/issues/33134)) confirm throws `Unsupported
FormDataPart implementation` under `expo/fetch` (SDK 56+'s new default global fetch) — meaning
recipe image upload, attachment upload, and AI image-to-recipe creation were all almost certainly
broken by the v1.6.1 upgrade. See the "Follow-up" note in the Expo SDK Upgrades section above for
the full fix (tracked `.env` with `EXPO_PUBLIC_USE_RN_FETCH=1`) and the two-part verification
(bundle inspection confirming the `expo/fetch`-install branch is dead-code-eliminated).
- Bumped to `1.6.2`/versionCode `23`. **v1.6.1's GitHub release/APK should NOT be installed** —
  it's still up (honest history), but v1.6.2 is the one to actually use.
- **NEEDS DEVICE TESTING, but scoped down to one real remaining item**: no device was connected
  this session. The fetch/multipart-upload risk is now resolved with reasonable confidence (verified
  at the bundle level, not just "should work"). What's left needing an actual look on a real
  device is the **edge-to-edge / status-bar layout risk** described in the Expo SDK Upgrades
  section — this app has no `SafeAreaView`/`useSafeAreaInsets` anywhere, and mandatory edge-to-edge
  is a genuine layout-paradigm change that only shows up visually, never in `tsc`/`expo-doctor`/the
  build. Check all 9 `paddingTop: 56` screens for correct spacing under the status bar before
  calling this upgrade fully done.

### Session 2026-07-19 (part 7) — translated the recipe edit screen — full app coverage complete, v1.6.0
Final piece of the "keep going" translation effort that began with v1.3.1's infrastructure-plus-
pilot. Every screen and shared component in the app is now translated into all 11 supported
languages (English, German, Spanish, French, Chinese, Hindi, Arabic, Bengali, Russian, Portuguese,
Urdu).
- Migrated `RecipeEditScreen` (~875 lines) to `useTranslation()` — new `"recipeEdit"` namespace,
  all 11 locales. Covers the top bar, photo picker, basic-info fields (name/description/yield/
  prep/cook/total time), the ingredient editor (including section-title toggling and the "Parse
  Ingredients" entry point), steps, tags, categories, notes, and attachments.
- Reuses `recipeDetail.addAttachmentButton`/`cannotOpenTitle`/`cannotOpenMsg`/`openAction`/
  `noAttachments` for its attachments list instead of duplicating identical copy already added in
  v1.5.4 — same screen-to-screen reuse discipline as `CookbookDetailScreen`'s reuse of `recipes.*`.
- Found and fixed **two more `t`-shadowing risks** (same recurring bug class caught in
  `RecipeFilterModal`, `RecipeSuggestionsScreen`, and `RecipeDetailScreen`): a tag-selection
  `.some(t => ...)`/`.filter(t => ...)` pair and the ingredient-lines `.filter(t => t.trim())`
  passed to `IngredientParseReviewModal` — both renamed (`sel`, `text`) before they could shadow
  `t()`.
- `npx tsc --noEmit` clean across all 11 locale JSON files + the migrated screen.
- Built + verified release APK signed with the upload key via `apksigner verify --print-certs`.
- Bumped to **1.6.0** (not another 1.5.x patch) since this closes out the entire multi-session
  full-app-translation effort — a meaningful milestone, not just another incremental batch.
- NEEDS DEVICE TESTING: this batch's translated strings, and more broadly — **no screen's
  translated strings in ANY of the 10 non-English languages have had a live on-device pass yet**
  across this entire effort (v1.3.1 through v1.6.0). All 11 locale files are also still
  AI-translated and unreviewed by native speakers. Both are the natural next steps now that
  coverage itself is complete, not further string migration.

### Session 2026-07-19 (part 6) — translated ingredient-parse review and the recipe detail screen, v1.5.4
Continuation of "keep going" toward full app-wide translation coverage — this is the largest single
screen tackled so far.
- Migrated `IngredientParseReviewModal` (`"ingredientReview"` namespace) and `RecipeDetailScreen`
  (`"recipeDetail"` namespace, ~1093 lines) to `useTranslation()`, all 11 locales.
- `RecipeDetailScreen` covers by far the most surface area translated in one screen: hero overlay
  actions (favorite/edit/share/PDF), meta stats (prep/cook/total/yield/serves), nutrition labels,
  all 4 tabs (ingredients/steps/notes/comments) and their empty states, the comment composer +
  delete flow, the share-link modal, the add-to-shopping-list picker modal, attachments, and the
  delete-recipe confirmation.
- **PDF export content is now translated too** — `buildRecipePdfHtml()` is a plain function (not a
  component), so it uses the same `import i18n from '../i18n'` + `i18n.t(...)` pattern already
  established for `lib/timeEstimate.ts`. Since this file also has a component using
  `useTranslation()`, its destructured `i18n` was renamed to `i18nInstance` to avoid shadowing the
  module-level import — see the new Localization-section note above if another file needs the same
  fix.
- Found and fixed **three separate `t`-shadowing risks** while migrating this file (same bug class
  already caught in `RecipeFilterModal` and `RecipeSuggestionsScreen`): a `.filter(t => t.id !== ...)`
  callback, a `TABS.map(t => ...)` callback, and a `shareTokens.map(t => ...)` callback — all
  renamed (`tok`, `tab`, `token`) before they could shadow the `t()` translation function.
- **Also fixed**: comment timestamps and share-link expiry dates called `toLocaleDateString()` with
  no locale argument (defaults to device locale, not the app's selected language) — same class of
  bug as v1.5.3's meal-plan date-header fix. Both now pass `i18nInstance.language`.
- `npx tsc --noEmit` clean across all 11 locale JSON files + both migrated files.
- Built + verified release APK signed with the upload key via `apksigner verify --print-certs`.
- NEEDS DEVICE TESTING: none of this batch's translated strings, including the PDF export and the
  locale-aware date fixes, have had a live on-device pass in any non-English language yet.

### Session 2026-07-19 (part 5) — translated Meal Plan, Shopping, and Cookbooks tabs, v1.5.3
Continuation of "keep going" toward full app-wide translation coverage — the next three tabs after
Recipes, per the order set in v1.5.2's notes.
- Migrated `MealPlanScreen`, `ShoppingListsScreen`, `ShoppingListDetailScreen`, `CookbooksScreen`,
  `CookbookDetailScreen` to `useTranslation()` — new `"mealPlan"`, `"shopping"`, `"cookbooks"`
  namespaces, all 11 locales.
- `MealPlanScreen`'s day-of-week strip (`DAYS` const) and meal-type labels (`MEAL_TYPE_LABELS`
  const) were hardcoded English arrays/records read directly in JSX — converted to
  `t('mealPlan.days', { returnObjects: true })` and a `useMemo`'d lookup built from per-key `t()`
  calls, same pattern as `GuideScreen`'s tip lists and `RecipeSuggestionsScreen`'s meal labels.
- **Also fixed**: the add-entry modal's date header (`"Mon, Jan 5"` style) called
  `toLocaleDateString('en', {...})` with a hardcoded locale — every other string on the screen
  would have been translated while this one stayed English regardless of language. Now passes
  `i18n.language` from `useTranslation()` instead. Worth checking for the same hardcoded-`'en'`
  pattern if another screen formats dates going forward.
- `ShoppingListDetailScreen` has the most pluralized strings translated so far in one screen
  (merge-duplicates confirm/result messages, the "Add N Recipe(s)" button) — used full CLDR
  `_one`/`_few`/`_many`/`_other` forms for Russian, `_one`/`_other` for the other 2-form languages,
  `_other`-only for Chinese/Arabic, matching the convention established for `recipes.footerCount`.
- `CookbookDetailScreen` reuses `recipes.*` keys instead of duplicating identical English strings
  (`emptySearchTitle`/`emptySearchSubtitle` for its search/filter-active empty state,
  `genericRandomError` for its random-recipe button) — same "common"-namespace-style reuse
  discipline as before, just cross-namespace instead of a shared namespace.
- `npx tsc --noEmit` clean across all 11 locale JSON files + all 5 migrated screens.
- Built + verified release APK signed with the upload key via `apksigner verify --print-certs`.
- NEEDS DEVICE TESTING: none of this batch's translated strings, including the locale-aware date
  formatting fix, have had a live on-device pass in any non-English language yet.

### Session 2026-07-19 (part 4) — translated the Recipes-tab flow, v1.5.2
Continuation of "keep going" toward full app-wide translation coverage.
- Migrated `RecipesScreen`, `AddRecipeScreen`, `RecipeSuggestionsScreen` to `useTranslation()` —
  new `"recipes"`, `"addRecipe"`, `"suggestions"` namespaces, all 11 locales.
- `RecipeSuggestionsScreen`'s `Picker` sub-component now takes an explicit `searchPlaceholder` prop
  instead of deriving it from `label.toLowerCase()` — locale-fragile (casing conventions differ),
  and RTL/non-Latin scripts don't have a meaningful "lowercase" transform at all.
- Renamed a `.map(t => t.name)` callback param to `tool` in the missing-ingredients/tools line —
  same class of `t`-shadowing bug already caught once in `RecipeFilterModal`; caught proactively
  here before it ever compiled wrong.
- See Localization section above for the updated list of translated vs. still-untranslated screens.
- `npx tsc --noEmit` clean across all 11 locale JSON files + the 3 migrated screens.
- Built + verified release APK signed with the upload key (`CN=Vorisek Labs, OU=Mealie Go`) via
  `apksigner verify --print-certs` — note `jarsigner -verify` alone reports "jar is unsigned" for
  these APKs, a known false negative since modern Android Gradle Plugin output uses the v2/v3
  signature scheme, which jarsigner doesn't check; `apksigner` is the correct tool going forward.
- NEEDS DEVICE TESTING: none of this batch's translated strings have had a live on-device pass in
  any non-English language yet.

### Session 2026-07-18 (part 2) — stale recipe view after edit, dead disableAmount field, v1.3.2
User reported: "adding an ingredient to an existing recipe manually and it's not displaying, but
every time I go to edit, I can see it still in there." Diagnosed as a stale-data bug, not a save
bug — see the new `disableAmount` note in the API Reference's Recipes section above for the second,
separately-discovered issue.
- **Root cause**: `RecipeDetailScreen` only fetched via a plain `useEffect` keyed on `slug` (fires
  once on mount). `RecipeEditScreen` is pushed onto the same native-stack and pops back via
  `navigation.goBack()` on save — so the detail screen kept showing whatever it had BEFORE the edit
  began, indefinitely, since nothing ever told it to refetch. `RecipeEditScreen` itself always
  looked correct because it re-fetches fresh on its own mount every time. **Fix**: replaced the
  plain `useEffect` with `useFocusEffect`, so it refetches every time the screen regains focus, not
  just the first time.
- Checked for the same bug class elsewhere (`grep` for `navigation.navigate('...Edit`) — this is
  the only detail→edit→back flow in the app, so no other screens needed the same fix.
- **Separately found and fixed**: `RecipeIngredient.disableAmount` doesn't exist on Mealie v3+ at
  all (existed in v2.x, removed in the v3 rewrite — confirmed against Mealie's actual schema
  source). Three places in the app treated it as if it reliably reflected server state after a
  reload, which it never has, in any version of this app — `!quantity` is what actually determines
  the behavior today and always has. Fixed those three; left its legitimate same-session use
  between the parse-review modal and the edit screen alone, since that never touches the server.
  Also dropped the field from the unrelated, entirely-unused `RecipeSettings` type (also not real).
- `npx tsc --noEmit` clean. **Not verified on a physical device** — no device was connected; Ken
  accepted shipping without a device pass again, verifying via Play Store update afterward.
- Bumped to `1.3.2`/versionCode `10`, shipped all three surfaces (GitHub repo pushed, GitHub Release
  `v1.3.2` with signed APK, AAB built for Play Console).

### Session 2026-07-18 (part 3) — old-Mealie-version warning, v1.3.3
Closed out the last item from part 1's feedback batch ("old mealie version is not supported? add a
pre version check?"), which had only been researched, not built, earlier in the day.
- Confirmed a real cutoff by diffing Mealie's own route tree across tags rather than guessing:
  `/api/households/*` (meal plans, shopping lists, cookbooks — core features this app depends on)
  was introduced in **v2.0.0**; nothing older can support large parts of this app.
- Added `isOldMealieVersion()` to `mealieApi.ts` (fails closed to "no warning" on anything that
  doesn't parse as a leading `x.y` version, e.g. Mealie's own `"develop"` dev-build string) and a
  non-blocking warning on `ConnectScreen`, using the `version` field from the same `/api/app/about`
  call already fetched for SSO detection — no new request added.
- Explicitly scoped as the achievable version of the ask, not full per-feature gating (confirmed
  with Ken before building) — true per-feature compatibility checking would need the same kind of
  endpoint-by-endpoint research as the `disableAmount`/comments findings above, repeated across
  every API surface the app touches, and would be its own multi-session effort like the i18n work.
- Added the new string to all 10 already-supported languages, keeping ConnectScreen's translation
  coverage complete rather than leaving an English-only string in a partially-translated screen.
- `npx tsc --noEmit` clean. Not verified on a physical device (same as parts 1–2 today). Bumped to
  `1.3.3`/versionCode `11`, shipped all three surfaces.

### Session 2026-07-18 (part 5) — researched OIDC rework, API-token sign-in, German, v1.4.0
The Authentik user came back on v1.3.4: **the manual button also fails** ("even after being logged
in, it just tells me to keep pressing it") — proving `document.cookie` genuinely can't see the
session on their setup, ruling out timing. Ken's explicit direction: **deep-dive Mealie's docs
before another guess, to limit back-and-forth with a generous reporter.** The research paid off —
see the rewritten SSO / OIDC login section above for the two findings (backend accepts cookie auth
on every version; cookie mechanics changed between versions in Nov 2025's #6601) and the resulting
version-proof detection: injected JS now asks the server (`/api/auth/refresh` with credentials)
instead of ever reading the cookie.
- Also shipped **API-token sign-in** on ConnectScreen (Mealie's documented third-party mechanism,
  guaranteed to work for SSO users independent of the WebView — confirmed in `api_tokens.py`) and
  **German** as the 11th language (requested by the same user), including translating
  `OidcLoginModal` itself (was hardcoded English) across all 11 locales.
- `npx tsc --noEmit` clean; not device-tested (no device connected; same accepted risk as all of
  today). Bumped to `1.4.0`/versionCode `13`, shipped all three surfaces. Release notes ask the
  user to include their Mealie server version if SSO still fails, and point at the API-token path
  as the works-regardless option.

### Session 2026-07-18 (part 6) — SSO diagnostic readout, v1.4.1
Ken asked directly: "did you add the advanced error readout just in case this fix doesn't cut it?"
It hadn't been. Added one — see the new "Diagnostic detail on failure" note in the SSO / OIDC
login section above for exactly what `reason` values the manual check now reports and displays.
- Also caught (via `tsc`, before committing) a JSON syntax bug an editor introduced in `zh.json`
  while adding the new key — smart/curly quotes substituted for two keys' string delimiters. Never
  shipped; worth remembering that `resolveJsonModule` makes `tsc` a real syntax check for every
  locale file, not just a formality — always re-run it after touching locale JSON by hand.
- `npx tsc --noEmit` clean. Not device-tested (no device connected). Bumped to `1.4.1`/versionCode
  `14`, shipped all three surfaces.

### Session 2026-07-19 (part 3) — translated shared components, v1.5.1
Ken: "let's keep going then, i want full translations everywhere." Surveyed remaining scope first
(`wc -l` across all screens/components — ~6,800 lines, ~20 files still English-only) and set
expectations that this spans several more releases, not one. This round: the shared
pieces used across multiple screens rather than a single feature area — `RecipeFilterModal`,
`FoodOrUnitPicker`, `CookModeModal`, `ActiveFilterChips`, and `lib/timeEstimate.ts` (see the new
Localization-section notes above for the `"common"` namespace and the non-React-lib translation
pattern). `npx tsc --noEmit` clean; not device-tested. Bumped to `1.5.1`/versionCode `17`, shipped
all three surfaces. **Next up**: the Recipes tab flow (`RecipesScreen`, `AddRecipeScreen`,
`RecipeSuggestionsScreen`), then Meal Plan, Shopping, Cookbooks, then the two largest screens last
(`RecipeDetailScreen` ~1093 lines, `RecipeEditScreen` ~875 lines).

### Session 2026-07-19 (part 2) — translated the Guide + Welcome screens, v1.5.0
Ken: "for the languages, it doesn't look like you translated the help guides. those need to be
translated into all the languages." Correct — `GuideScreen`/`WelcomeScreen` were still hardcoded
English. Extracted ~35 strings (mostly full sentences, not short labels — 27 tip strings across 5
sections plus intro/header/welcome copy) into new `"guide"`/`"welcome"` namespaces in `en.json`,
translated into the other 10 already-supported languages (no new languages this round). See the
Localization section above for the `returnObjects: true` note (needed since `GuideScreen`'s tips
are arrays, not plain strings). `npx tsc --noEmit` clean; not device-tested (no device connected).
Bumped to `1.5.0`/versionCode `16`, shipped all three surfaces.

### Session 2026-07-19 (part 1) — proxy-header trim + honest login errors, v1.4.2
A different user reported proxy headers "should work" but login always fails with "invalid
username," despite the same credentials working when connecting locally (bypassing the proxy).
Deep-dove Mealie's docs again first (installation/backend-config.md — found the account-lockout
policy, `SECURITY_MAX_LOGIN_ATTEMPTS`/`SECURITY_USER_LOCKOUT_TIME`, and confirmed nothing
Mealie-side needs special handling for arbitrary custom headers), then re-audited our own proxy
header code line by line rather than guessing. See the new note in the Custom proxy headers section
above for the two real bugs found (value-trimming, honest non-JSON error surfacing in `login()`).
Root cause not confirmed for this specific user — no way to reproduce their proxy setup — but both
fixes are real regardless, and the improved error message should self-diagnose if it recurs.
`npx tsc --noEmit` clean. Not device-tested (no device connected). Bumped to `1.4.2`/versionCode
`15`, shipped all three surfaces.

### Session 2026-07-18 (part 4) — first live SSO report, hardened OidcLoginModal, v1.3.4
A user (Authentik provider) updated to v1.3.0 and reported the exact untested risk flagged since
that release: the OIDC login completes inside the WebView, but the app never finishes signing in.
See the updated SSO / OIDC login section in the API Reference above for full detail. Couldn't
reproduce without a live OIDC-enabled server, so hardened three plausible causes at once rather
than guessing at one: cookie-value quote-stripping, a redundant per-page-load check, and a manual
"I've signed in — Continue" fallback button that's always tappable (fixed a related layout bug
where the loading overlay could have covered anything placed after it). Also gave the `WebView` an
explicit `flex: 1` it never had. **Still not confirmed fixed** — asked the reporting user to try
the manual button specifically, since whether that also fails is the key signal for what to check
next. `npx tsc --noEmit` clean. Bumped to `1.3.4`/versionCode `12`, shipped all three surfaces.

### Session 2026-07-18 (part 1) — batch of user feedback: ingredient notes/sections, comments bug, SSO, v1.2.2 + v1.3.0 + v1.3.1
Five pieces of user feedback arrived at once; triaged each before touching code rather than
building blind. Confirmed the redirect-downgrade fix from the previous session actually worked for
the reporting user first.

**v1.2.2 (three items, shipped as one release):**
- **Ingredient note field always editable** — `IngredientParseReviewModal.tsx`'s per-ingredient
  Note field in the parse-review dialog was a read-only `Text`, shown only when already non-empty.
  Now always shown and editable (`updateCurrentNote`).
- **Fixed the comments bug** — see the new Comments section in the API Reference above. Real root
  cause (wrong path, `/api/recipes/comments` instead of `/api/comments`), confirmed against
  Mealie's actual router source, not a guess.
- **Ingredient section titles** ("Preparation"/"Main"/"Sauce") — confirmed via Mealie's own
  `RecipeIngredient` schema and its web editor (`RecipeIngredientEditor.vue`'s `toggleTitle()`)
  that this is an existing per-ingredient `title` field with a "toggle section" UI, not a separate
  divider type — matched that exact behavior instead of inventing something new.
  `RecipeEditScreen` gets a per-row toggle; `RecipeDetailScreen` and `CookModeModal` render the
  title as a heading above that ingredient.

**v1.3.0 (SSO/OIDC login — the bigger item):**
See the new SSO / OIDC login section in the API Reference above for the full technical trace
(Mealie's OIDC flow is web-only by design; bridged via an embedded WebView reading a non-httpOnly
cookie Mealie's own SPA sets). Also fixes a related dead end: `allowPasswordLogin: false` (SSO-only
servers) previously meant the app couldn't log in at all, silently.
- New dependency: `react-native-webview`. New component: `OidcLoginModal.tsx`.
- `ConnectScreen` fetches `/api/app/about` on server-URL blur and conditionally shows password
  fields / an OIDC button / both — fails open to password fields on any unknown/unreachable case,
  confirmed by re-reading the full diff before shipping (this touches the login screen every user
  goes through, so a regression here would be far worse than in a single feature screen).
- **NOT verified live** — no OIDC-enabled Mealie server was available to test against, and no
  device was connected this session (Ken accepted the risk and verified via Play Store update
  instead, same as the previous session's redirect fix). `npx expo install --check` clean, Gradle
  build succeeded, `react-native-webview` linked without error. If SSO login is reported broken,
  start with the SSO section in the API Reference above.

**v1.3.1 (i18n foundation — pilot, not complete):**
See the new Localization (i18n) section in the API Reference above. Ken asked for "language
support," ambiguous between UI translation and recipe/import-time language handling (there's
already a `translateLanguage` param on image-import for the latter) — he wants both, and for the
UI half, picked "top 10 most common languages" when asked to prioritize.
- Given ~500+ strings across ~15 screens is not a same-session task, shipped as infrastructure +
  a 2-screen proof of concept (ConnectScreen, SettingsScreen) rather than attempting the whole app
  blind. New dependencies: `i18next`, `react-i18next`, `expo-localization`.
- **`App.tsx` now gates its very first render on `initI18n()`** — the highest-stakes change of this
  session, since it affects every app launch for every user, not just new logins or a single
  screen. Hardened so it can never reject/hang (see the Localization section above) after
  realizing the initial version had no `.catch()` at the call site.
- **Remaining ~13 screens still need migrating** — this is the clear next step for continuing this
  feature, screen-by-screen (see the "how to migrate another screen" note in the Localization
  section above), not a giant one-shot sweep.
- **NOT verified live** — no device was connected this session; Ken accepted the risk again and
  verifies via Play Store update. `npx expo install --check` clean, Gradle build succeeded,
  `expo-localization` linked without error.

All three releases this session: `npx tsc --noEmit` clean throughout. Shipped all three surfaces
each time (GitHub repo pushed, GitHub Release with signed APK cut and verified via `apksigner
verify --print-certs`,
AAB built) — Ken uploads the AAB to Play Console himself.

### Session 2026-07-17 (part 3) — self-healing retry for POST-downgraded-to-GET on redirect, v1.2.1
A different user reported "Import from URL" failing with `405: {"detail":"Method Not Allowed"}`
against a working chefkoch.de URL that imported fine for Ken on his own server. Diagnosed by
pulling Mealie's actual GitHub source for both parties' exact server versions (v3.19.2 vs v3.20.1)
rather than guessing:
- Confirmed via `recipe_crud_routes.py` at both tags that `@router.post("/create/url", ...)` is
  registered identically in both — ruled out a server-version/endpoint-path mismatch.
- Confirmed via `scraper_strategies.py`/`scraper.py` that Mealie's own scraper never passes through
  an origin site's status code — any scrape failure (including a geo-block) surfaces as its own
  400, never a raw passthrough status. This ruled out the user's "is it a Germany/geo-blocking
  thing?" theory — a 405 specifically cannot originate from chefkoch.de being blocked.
- The literal error body (`{"detail":"Method Not Allowed"}`) is Starlette/FastAPI's own default
  405 response shape — confirmed the request really did reach Mealie's own backend rather than a
  generic proxy/CDN block page, which would look different.
- Landed on: the request most likely got silently redirected (e.g. a server force-redirecting
  http → https, common with Nginx Proxy Manager/Caddy/Traefik defaults) and downgraded from POST to
  GET along the way — standard behavior for most HTTP clients (incl. Android's OkHttp, which RN's
  `fetch` uses) following a 301/302. A GET on a POST-only route is exactly what produces this exact
  Starlette 405.
- **Fix (self-healing, not a guess-and-hope)**: verified Mealie's API never legitimately returns
  405 during normal use, so treating any 405 as "retry once against the opposite http/https scheme"
  is always safe — a real 405 means the server never processed the request at all, so there's no
  duplicate-write risk. Added `flipUrlScheme()` + `retryOnRedirectDowngrade()` in `mealieApi.ts`,
  wired into `request()`, `requestMultipart()`, and `login()` (the last of these needed a return-
  shape change to `{ token, serverUrl }` since the resolved URL can differ from what the user
  typed — `ConnectScreen` now persists whichever URL actually worked). This protects every API call
  the app makes, not just URL import, and is completely inert for the normal case where a 405 never
  happens.
- `npx tsc --noEmit` clean. Built + verified release APK signature via `apksigner verify
  --print-certs`. **NOT yet device-tested this round** — no device was connected when this shipped;
  Ken is updating via the Play Store himself. Also not verified against a real
  redirect-downgrade-affected server (no such server available to test against) — the fix is
  reasoned from first principles (RFC 7231 method-downgrade-on-redirect + confirmed Mealie source
  behavior), not confirmed live yet. If the original reporting user still hits this after updating,
  that's the next signal to chase.
- Bumped to `1.2.1`/versionCode `6` (v1.2.0 had already been released the same day, so this
  couldn't reuse that version). Shipped all three surfaces: pushed to `Vorisek-Labs/mealie-go`, cut
  GitHub Release `v1.2.1` with the signed APK, built `app-release.aab` — **Ken still needs to
  upload the AAB to Play Console**.

### Session 2026-07-17 (part 2) — custom proxy header support, v1.2.0 release
User feedback from a Play Store reviewer/user asked for "a proxy header for security" — interpreted
as: their Mealie server sits behind a reverse proxy (Cloudflare Access, Authelia, an API-key-gated
Nginx config, etc.) that requires its own custom header before letting requests through to Mealie
at all. See the new "Custom proxy headers" section above for the full technical detail.
- **Added**: collapsed "Using a proxy header?" link on the Connect screen, expanding to repeatable
  header name/value rows (value masked like a password) with their own independent "remember these
  headers" toggle. Headers are sent on every request including sign-in.
- This also closed a gap: the prior session (part below, "Add Create from Image...") had already
  bumped `app.json` to `1.2.0`/versionCode `5` but never actually cut that release — folded this
  feature into that same unreleased version rather than bumping again.
- Built + installed release APK on device (`R5CN20KJXDL`), confirmed clean launch via logcat (no
  FATAL/AndroidRuntime errors), user confirmed the Connect screen UI looks right and expands
  cleanly. `npx tsc --noEmit` clean.
- Shipped all three release surfaces per the standing checklist: pushed to
  `Vorisek-Labs/mealie-go`, cut GitHub Release `v1.2.0` with the signed APK attached (verified via
  `apksigner verify --print-certs`, not `jarsigner`), and built `app-release.aab` — **still needs
  Ken to actually upload the AAB to Play Console**, that part is outside this repo.
- **NEEDS DEVICE TESTING**: the actual round-trip against a real reverse-proxy-gated server —
  nothing available in this session to test against. UI and normal (non-proxied) login flow are
  confirmed working; whether the headers actually get a real proxy to let a request through has
  not been verified end-to-end.

### Session 2026-07-17 — Play Store approved, links updated
- **App approved and live on Google Play**: https://play.google.com/store/apps/details?id=com.voriseklabs.mealiego
- Added a "Get it on Google Play" link to this repo's README, near the existing website link.
- Updated `mealiego.voriseklabs.com` (nav, hero, footer) and the `voriseklabs.com` Apps section
  (badge changed from "Closed Beta" to "On Google Play", CTA changed from a beta-request mailto
  link to "Visit Mealie Go" + "Get it on Google Play") to reflect the live listing — both of those
  sites live in `Vorisek-Labs/mealie-go-private` (website) and the separate main-site repo, not
  here.

### Session 2026-07-10

### Session 2026-07-10 (part 2) — open source release, Play Store prep, prep/cook time + Cook Mode, v1.1.0
Large session covering going public, Play Store asset prep, and a new feature batch.

**Going public / security**
- Made the repo public under the MIT License, scrubbed AI-authorship trailers and personal info
  (device serial, absolute paths, personal emails) from CLAUDE.md before doing so.
- Full security audit: moved `SavedAccount[]` (saved login credentials) from plaintext AsyncStorage
  to `expo-secure-store` with a one-time migration; removed unused `RECORD_AUDIO`/
  `SYSTEM_ALERT_WINDOW` permissions via `android.blockedPermissions`; documented the
  `usesCleartextTraffic` tradeoff in the README instead of "fixing" it (breaks self-hosted `http://`
  servers otherwise).
- Added a **"Remember this account" toggle** on ConnectScreen — off by default it now skips saving
  credentials entirely and actively purges any pre-existing saved entry for that server+username
  (`removeAccount()` in `mealieApi.ts`), so security-conscious users aren't forced into the
  quick-switch credential store.

**Play Store prep**
- Set up durable release signing (see Play Store Release Signing section above) and produced the
  first signed AAB.
- Built Play Store listing assets (icon, feature graphic, screenshots, listing copy) and a
  marketing/privacy/terms website, **deployed to Cloudflare Pages at `mealiego.voriseklabs.com`**
  (not `mealie.voriseklabs.com` — that subdomain was already in use by Ken's actual live Mealie
  server; caught this before it caused a DNS conflict).
- **`store/` and `website/` were moved out of this public repo** into a new private repo,
  `Vorisek-Labs/mealie-go-private` — they're Play Store/marketing assets, not app source, and don't
  belong in a public OSS repo. History was scrubbed with `git filter-repo` (force-pushed) so neither
  directory is recoverable from old commits in the public repo either. `.gitignore` now excludes
  both paths so they don't get re-added by accident. To edit the website going forward, clone
  `mealie-go-private` separately — it's not part of this working directory's git history anymore.
- Cut GitHub Releases `v1.0.0` and `v1.1.0` (signed release APK attached to each) as an
  alternate/no-Play-Store-required download path for self-hosters.
- Worked through the Play Console "App content" declarations with the user — notably: sign-in IS
  required (the app does nothing without a connected Mealie server), which per Play's binary
  App-access model means a **dedicated demo Mealie server + demo account still needs to be created**
  for reviewer credentials (not the user's personal server) — this is unresolved, tracked as a
  TODO. Data Safety "collects/shares required data types" was answered **No**, matching verified
  live-Play-Store precedent from Nextcloud/Home Assistant (both self-hosted, zero-developer-backend
  apps) despite Google's abstract "collect" wording being ambiguous about user-configured
  third-party endpoints. Health features declared **none** — meal planning and nutrition display
  are both passive/organizational, not the active tracking/goal-management Google's own category
  definitions require.

**New features**
- Prep/Cook/Total time stats moved to right under the recipe title (previously below the
  description).
- **Cook time display bug fixed**: Mealie's own edit UI writes "Cook Time" to `performTime`, not
  `cookTime` (confirmed against Mealie's actual schema/frontend source) — `cookTime` is a legacy
  field only populated by URL-import scrapers. The app now reads `performTime` first, falls back to
  `cookTime` for imported recipes. `RecipeEditScreen`'s "Cook Time" field now writes to
  `performTime` too, so edits made in this app show up correctly in Mealie's own web UI.
- Raw ISO 8601 duration text (e.g. `"PT30M"`, left over from an inconsistent upstream import) is
  now reformatted to readable text (`"30 min"`) wherever time is displayed, instead of showing the
  raw string.
- **Separate Prep Time / Cook Time filters** (`src/lib/timeEstimate.ts`), each with independent
  15/30/60/120-"min or less" buckets (inclusive — labels say "or less", not "under", to be
  accurate), between Categories and Tags in the filter modal on both Recipes and Cookbook screens.
  Mealie has no server-side time filter (prep/cook time are freeform text, not numeric), so this
  pulls the full matching set and filters client-side, same trick already used for "favorites
  only".
- Fixed a layout bug where Prep/Cook/Total/Serves labels misaligned when one value wrapped to two
  lines (e.g. "4 hours 5 minutes") — each stat's value now sits in a fixed two-line-tall centered
  box so labels stay aligned regardless of value length.
- **Cook Mode** (`src/components/CookModeModal.tsx`): full-screen step-by-step view, reachable via
  a "👨‍🍳 Start Cooking" button at the top of a recipe's Steps tab. Prev/Next arrow navigation
  (not Mealie's own side-by-side scroll layout — confirmed via research that Mealie's web Cook Mode
  has no step-by-step arrows, this is a deliberate mobile-specific adaptation), a toggleable
  ingredients panel (Mealie's web Cook Mode does show ingredients alongside steps, so this part
  matches upstream), and `expo-keep-awake` keeps the screen on for as long as it's open — no
  toggle, matches the explicit ask for "no screen turning off... while in cook mode".
- Bumped to `1.1.0` / `versionCode: 2` for this batch.
- Built + installed on device (`R5CN20KJXDL`), confirmed clean launches via logcat after every
  change in this session. `npx tsc --noEmit` clean throughout.
- **NEEDS DEVICE TESTING**: none of this batch's UI has had a live hands-on pass from the user
  beyond what was already spot-checked mid-session (cook time display/filters/Cook Mode were
  confirmed working; the layout/label fixes and v1.1.0 rebuild have NOT been re-verified on device
  since the version bump).
- **STANDING INSTRUCTION (added this session)**: any time an app update is made, all three of these
  need updating together — the GitHub repo (`mealie-go`, source), the release APK attached to the
  matching GitHub Release, and the AAB for Google Play Console. Don't let one lag the others.

### Session 2026-07-10 (part 1) — first signed release AAB, for Play Console upload
- Generated the Play Store upload keystore (`mealie-go-upload-key.jks`, project root, gitignored)
  and wired up durable release signing — see the new Play Store Release Signing section above for
  full detail (keystore location, `~/.gradle/gradle.properties` credentials, the
  `withReleaseSigning` config plugin, and the forward-slash-path gotcha that broke the first
  attempt).
- Added `android.versionCode: 1` to `app.json` (required by Play Console, wasn't set before since
  nothing had shipped past local ADB installs yet).
- Built and verified `app-release.aab` — confirmed via `jarsigner -verify` that it's actually
  signed with the upload key (`CN=Vorisek Labs, OU=Mealie Go`), not the debug keystore the RN/Expo
  template defaults to.
- NEEDS: Ken to actually create the Play Console listing and upload this AAB — that part is fully
  outside this repo/codebase.

### Session 2026-07-09 (part 8) — full security audit + fixes, ahead of going public
User asked for a full security audit ahead of/after making the repo public, since self-hosters
(the app's whole audience) are exactly the people who'll pick apart a public repo's security.
- **FIXED (high severity)**: `SavedAccount[]` (login screen's multi-account quick-switch, which
  stores passwords for autofill) was persisted in plaintext via AsyncStorage — unencrypted at
  rest, AND included in Android's default app-data backup (the `expo-secure-store` backup-exclusion
  rules only protect *its own* prefs file, not AsyncStorage). Moved to `expo-secure-store`, with a
  one-time migration in `getSavedAccounts()` that reads any legacy plaintext copy, re-saves it
  encrypted, and deletes the plaintext original. See the new Security section above.
- **FIXED (low severity)**: removed `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW` from the Android
  manifest via `android.blockedPermissions` in `app.json` — these were part of Expo's default
  prebuild template, not used by anything in this app. Confirmed via the actual merged manifest
  (`android/app/build/intermediates/merged_manifests/release/.../AndroidManifest.xml`) that both
  are gone from the final build. Deliberately did NOT remove `READ/WRITE_EXTERNAL_STORAGE` — those
  ARE used, by `expo-image-picker`'s camera-roll picker, confirmed by reading its manifest.
- **Documented (medium severity, not fixed — accepted tradeoff)**: `usesCleartextTraffic: true` is
  app-wide, not host-scoped. Necessary for self-hosted `http://` servers on a home LAN; added a
  Security Notes section to the README explaining the risk and recommending HTTPS/VPN for anyone
  exposing their server beyond their LAN.
- Audited and found clean: PDF export's HTML builder escapes all interpolated text fields; no
  `eval`/`WebView`/`dangerouslySetInnerHTML` anywhere; no hardcoded secrets; `npm audit`'s 16
  moderate advisories are all in the Expo/Metro CLI build toolchain, not the shipped app bundle.
- Built + installed on device, confirmed clean launch via logcat, confirmed the two blocked
  permissions are actually absent from the final merged manifest. `npx tsc --noEmit` clean.
- NEEDS DEVICE TESTING: sign out and back in to exercise the SecureStore migration path end-to-end
  (confirm the saved-account dropdown still offers your account and autofills the password
  correctly) — this wasn't something drivable via adb alone, needs an actual hands-on pass.

### Session 2026-07-09 (part 5) — onboarding: Welcome screen + in-app Guide
- **Welcome screen** — shown once, the first time the app has a logged-in user after install
  (`lib/onboarding.ts` AsyncStorage flag, device-level, survives logout/re-login). "View Quick
  Guide" or "Continue to App".
- **Guide screen** — a root-level modal with quick-reference sections (Recipes, Meal Plan,
  Shopping, Cookbooks, Settings). Reachable from Settings ("How to Use Mealie Go"), and from small
  unobtrusive "?" buttons in the MealPlan and Shopping headers that scroll straight to that
  section via a route param.
- Restructured `RootNavigator` to add a root-level `RootStack` (Welcome/MainTabs/Guide) above the
  tab navigator — needed so Guide/Welcome aren't stuck inside any one tab's own nested stack.
  `navigateToGuide()` walks up parent navigators dynamically to reach it from anywhere.
- Built + installed on device (YOUR_DEVICE_SERIAL), confirmed clean launch via logcat. `npx tsc --noEmit` clean.
- NEEDS DEVICE TESTING: fresh-install Welcome flow (hard to test without wiping app data), both "?"
  guide links scroll to the right section, Settings guide link.

### Session 2026-07-09 (part 7) — cookbook filtering, random recipe, favorites/filter-icon polish
User feedback after trying part 6's features:
- **Fixed**: "favorites only" toggle on RecipesScreen was filtering client-side over only the
  currently-*loaded* page of `recipes`, so favorites set via Mealie's own web UI (or just
  alphabetically past what had been paginated in) never showed even though the favorite flag
  itself was fetched correctly. Now fetches the full matching recipe set (`perPage: 1000`,
  respecting current search/filters) whenever favorites-only is active, instead of relying on
  pagination state that was never meant to represent "everything."
- **Changed**: filter button icon `⚙` → `▤` — the gear read as generic app settings (and visually
  collided with the actual Settings tab) rather than "filter."
- **Added**: Clear All button on `RecipeSuggestionsScreen`'s ingredient/tool picker — deselecting
  many chips one at a time was the friction point called out.
- **Extracted** `useRecipeFilterOptions`, `RecipeFilterModal`, `ActiveFilterChips` (see Shared
  recipe list/filter pieces above) so CookbookDetailScreen could get the same filtering as the
  main list without copy-pasting ~200 lines. `useRecipes` now takes an optional cookbook slug.
- **Added to CookbookDetailScreen**: search, tag/category/tool/food filters, 🎲 random-within-
  cookbook — confirmed via Mealie's source that `cookbook` combines with the organizer filters in
  one request, so this wasn't just possible but a single shared implementation. Mealie's own web
  app doesn't offer this inside a cookbook, so this is ahead of upstream here.
- **Added**: 🎲 random-recipe button on the main RecipesScreen too (`api.getRandomRecipe()`
  generalized to accept the same filter/cookbook params as `getRecipes()`, so "random" always
  respects whatever search/filters are currently active).
- Removed `api.getCookbookRecipes()` / `useCookbookRecipes()` — fully superseded by
  `api.getRecipes({ cookbook })` / `useRecipes(cookbookSlug)`.
- Built + installed on device (YOUR_DEVICE_SERIAL), confirmed clean launch via logcat. `npx tsc --noEmit` clean.
- NEEDS DEVICE TESTING: all of the above, especially the favorites fix (needs a Mealie account
  with favorites set via the web UI to actually verify) and cookbook filtering/random.

### Session 2026-07-09 (part 6) — fixed Welcome-before-login bug, wired 2 more real Mealie features
User caught the Welcome screen appearing on an auto-restored session (before any conscious login
action) and asked to confirm/wire two features they remembered from Mealie proper:
- **Fixed**: Welcome now gated on `AuthContext.justSignedIn` (true only inside `signIn()`, never
  during `checkSession()`'s auto-restore) AND the persisted `hasSeenWelcome` flag — see Onboarding
  section above.
- **Confirmed real via Mealie source** (both were completely unwired in our app before this):
  multi-recipe shopping list building (`POST .../lists/{id}/recipe`, bulk array body) and
  ingredient/tool-based recipe suggestions (`GET /api/recipes/suggestions`) — see API Reference.
- **Added**: "🍽 From Recipes" on ShoppingListDetailScreen — search, multi-select recipes, add all
  their ingredients in one request. Also fixed `addRecipeToShoppingList`'s pre-existing bug (sent
  a bare object where the API requires a JSON array — would have 422'd, never actually exercised
  before this) and consolidated `generateFromMealPlan` onto the same corrected bulk call.
- **Added**: new `RecipeSuggestionsScreen` ("🥕 What Can I Make?", reachable from the Recipes tab
  header) — pick foods/tools you have, see suggested recipes with what's missing called out.
- **Added**: "Add Ingredients to Shopping List" button on RecipeDetailScreen's ingredients tab —
  this was already *claimed* in the Guide's Recipes section from part 5 but never actually built;
  fixed the claim by building it rather than walking back the text.
- Updated Guide content in both the Recipes and Shopping sections to describe all of the above.
- Built + installed on device (YOUR_DEVICE_SERIAL), confirmed clean launch via logcat. `npx tsc --noEmit` clean.
- NEEDS DEVICE TESTING: all of the above, plus re-verify the Welcome timing fix (sign out and back
  in — should show Welcome; force-quit and reopen while still signed in — should not).

### Session 2026-07-09 (part 4) — fixed post-feature-push crash + login network error
Two bugs surfaced only after real device use of part 3's changes:
- **App crashed on launch**: `expo-image-picker` (already in package.json pre-session, at 16.0.6)
  had drifted out of sync with Expo SDK 53 — incompatible native module config schema, so
  `ExponentImagePicker` never linked, crashing the instant JS touched it. Two other packages
  (`expo-secure-store`, `expo-system-ui`) were quietly outdated the same way. Fixed via
  `npx expo install --fix` + full `expo prebuild --clean` + rebuild. See the Gotcha callout in
  Build Commands — **run `npx expo install --check` after any `npm install`**.
- **Login failed with a network error** even with correct credentials: the `expo prebuild --clean`
  above pulled in newer Expo tooling that no longer auto-applies the top-level
  `android.usesCleartextTraffic` app.json key (needed since the user's server is `http://`, and
  Android blocks cleartext by default). Fixed by installing `expo-build-properties` and setting
  `usesCleartextTraffic` through its plugin config instead — see Gotcha callout in Build Commands.
- Crash fix confirmed via logcat (clean launch, no native-module errors). The cleartext fix was
  verified by confirming the manifest attribute is present after rebuild — **not yet confirmed
  against the user's real server**; if login still fails, check that attribute first (see Gotcha).

### Session 2026-07-09 (part 3) — feature-parity push: uploads, cookbooks, favorites, share links, units, PDF
Added everything identified as missing vs. the Mealie web app, per user request:
- **Recipe image upload/replace** — camera icon on the hero image (RecipeDetailScreen), Alert
  action sheet → camera or library via `expo-image-picker` → `api.updateRecipeImage()`.
- **Attachment upload** — "+ Add" in the Attachments section, `expo-document-picker` → any file
  type → `api.uploadRecipeAsset()`.
- **Cookbook create/edit/delete** — CookbooksScreen: "+" to create, long-press card for Edit/Delete,
  name + description + public toggle. `useCookbooks` gained `createCookbook`/`updateCookbook`/`deleteCookbook`.
- **Silent JWT refresh** — `AuthContext` calls `/api/auth/refresh` every 6h and on app-foreground
  (AppState listener). Non-fatal if it fails; existing token keeps working until it actually expires.
- **Favorites** — new `FavoritesContext` (loads `/api/users/{id}/favorites` once, shared across
  screens). Heart toggle on `RecipeCard` and `RecipeDetailScreen`; "favorites only" filter button
  in the Recipes header (client-side filter over already-loaded pages).
- **Share links** — Share button on RecipeDetailScreen now opens a modal to create/list/revoke
  `/api/shared/recipes` tokens and share the public `{serverUrl}/g/{groupSlug}/shared/r/{token}` URL.
  Replaced the old (broken — hardcoded `/g/home/r/`) share behavior.
- **Unit system toggle** — client-side only (see API Reference section for why). Toggle in
  Settings and inline on the ingredients tab; converts ingredient quantities + instruction
  temperatures for display only, never writes back to the recipe.
- **Recipe PDF export** — "PDF" button on RecipeDetailScreen, builds an HTML recipe sheet
  (fetches the image as a base64 data URI first, auth headers don't survive into `expo-print`'s
  renderer otherwise), `Print.printToFileAsync` → `Sharing.shareAsync`.
- New native deps: `expo-image-picker` (was already installed, unused — now used), `expo-document-picker`,
  `expo-print`, `expo-sharing`. Ran `npx expo prebuild --platform android` to link them + regenerate
  the icon (still correct — prebuild reads from the already-fixed `assets/adaptive-icon.png`).
- Built + installed on device (YOUR_DEVICE_SERIAL). `npx tsc --noEmit` clean throughout.
- NEEDS DEVICE TESTING: all of the above — none of it has been exercised against a real Mealie
  server yet. Pay particular attention to: image/attachment upload permissions prompts, share link
  format against the user's actual `groupSlug`, PDF export image embedding.

### Session 2026-07-09 (part 2) — app icon safe-zone fix
- FIXED: home screen icon clipped the phone outline top/bottom. Root cause: source icon was a
  full-bleed 1024×1024 design (touching all 4 edges), but Android's adaptive-icon mask only
  guarantees the center ~66% is visible. Regenerated `assets/icon.png` + `assets/adaptive-icon.png`
  and all `android/.../mipmap-*/ic_launcher*` files with the glyph shrunk to ~62%, recentered.

### Session 2026-07-09 (part 1) — media URL fix + tools/foods filters
- FIXED: recipe images not displaying + attachments failing with 422 UUID error.
  Root cause: media endpoints (`/api/media/recipes/{recipeId}/...`) take the recipe
  **UUID**, not the slug. `recipeImageUrl`, `recipeImageSource`, `recipeAssetUrl` now
  take `recipe.id`; RecipeCard and RecipeDetailScreen updated. Images now sent with
  Bearer auth header via `recipeImageSource`.
- ADDED: filter recipes by **tools** and **foods** (alongside existing tags/categories).
  New API calls `api.getTools()` (`/api/organizers/tools`) and `api.getFoods()` (`/api/foods`).
  `getRecipes` now accepts `tools` (slugs) and `foods` (UUIDs) params.
  `useRecipes` refactored to a single `RecipeFilters` object; filter modal has 4 chip
  sections via shared `ChipSection` component. New `RecipeTool` type.
- Built + installed on device (YOUR_DEVICE_SERIAL). `npx tsc --noEmit` clean.
- NEEDS DEVICE TESTING: images on recipe list/detail, attachment open, tools/foods filters.

**Session 1 — 2026-06-29**

### Setup
- [x] npm install
- [x] Assets copied from Kindling
- [x] `npx expo prebuild`
- [x] ADB build
- [x] App launches on device

### What's been written (Session 1)
All source files scaffolded and ready for `npm install + prebuild`:

**Infrastructure**
- [x] package.json (Expo 53, RN 0.79.6, matches Kindling)
- [x] tsconfig.json, babel.config.js, app.json, .gitignore
- [x] App.tsx

**Core**
- [x] src/theme/index.ts — herb green dark palette
- [x] src/types/index.ts — all Mealie types
- [x] src/lib/mealieApi.ts — full API client, login(), recipeImageSource()
- [x] src/context/AuthContext.tsx — user, serverUrl, token, signIn, logout
- [x] src/navigation/RootNavigator.tsx — auth gate + 5 tabs + nested stacks

**Hooks**
- [x] useRecipes.ts — list, search, pagination
- [x] useMealPlan.ts — week-bounded plan entries
- [x] useShoppingLists.ts — lists + detail (toggle, add, delete)
- [x] useCookbooks.ts — cookbooks + cookbook recipes

**Screens (all written)**
- [x] ConnectScreen.tsx — 3-field login (URL + username + password)
- [x] RecipesScreen.tsx — search, paginated list, pull-to-refresh
- [x] RecipeDetailScreen.tsx — hero image, 3-tab (ingredients/instructions/notes), delete
- [x] AddRecipeScreen.tsx — URL import or manual create (modal)
- [x] MealPlanScreen.tsx — week nav, day strip, entries by meal type
- [x] ShoppingListsScreen.tsx — list of lists, create modal, long-press delete
- [x] ShoppingListDetailScreen.tsx — check-off items, add bar, unchecked/checked sections
- [x] CookbooksScreen.tsx — 2-col grid
- [x] CookbookDetailScreen.tsx — recipe list within cookbook
- [x] SettingsScreen.tsx — server info, user info, sign out

**Components**
- [x] RecipeCard.tsx — image with auth headers, name, description, time/category
- [x] EmptyState.tsx

### Next Session — Pick up here:
1. Confirm login now works against the user's real (http://) server — the cleartext-traffic fix
   was verified in the manifest but not yet against a live login attempt.
2. Device-test everything from part 3 (uploads, cookbooks, favorites, share links, units, PDF),
   part 5 (Welcome/Guide), part 6 (Welcome timing fix, shopping-list-from-recipes, What Can I
   Make?, recipe → shopping list button), and part 7 (favorites-only fix, cookbook filtering,
   random recipe button) — none of it has been exercised live yet.
3. Fix any bugs found during real device testing

### Package versions pinned (do not change without testing)
- **As of 2026-07-22 (Expo SDK 53 → 57 upgrade, see Expo SDK Upgrades section above)**:
  `expo` ~57.0.8, `react-native` 0.86.0, `react` 19.2.3, `react-native-screens` ~4.26.0,
  `react-native-safe-area-context` ~5.7.0, TypeScript ~6.0.3 — all `expo-*` packages bumped to
  their SDK 57 releases. `babel-preset-expo` is now an explicit devDependency (previously relied on
  npm hoisting, which stopped working — see Build Commands gotcha). `metro.config.js` now exists
  (didn't before) and is required for SDK 57's Metro tree-shaking serializer to work at all.
- expo-asset — REQUIRED, omitting it causes `Cannot find native module 'ExpoAsset'` crash on launch
- expo-image-picker, expo-document-picker, expo-print, expo-sharing — added 2026-07-09 for
  photo/attachment upload + PDF export; installed via `npx expo install` (SDK-53-matched versions).
  Run `npx expo install --check` after any `npm install` — see Gotcha in Build Commands, one of
  these silently drifted out of SDK compatibility mid-session and crashed the app.
- expo-build-properties — added 2026-07-09, now the only supported way to set
  `android.usesCleartextTraffic` (see Gotcha in Build Commands; the bare app.json key stopped working)
- expo-file-system — added 2026-07-11, **required by `expo-image-picker`'s camera capture on
  Android even though it's not declared as a dependency in `expo-image-picker`'s own
  `package.json`** (only `expo-image-loader` is). Without it, `launchCameraAsync` throws
  `Module expo.modules.interfaces.filesystem.AppDirectories not found` at runtime — permission
  grants fine, the camera app never opens. `npx expo install --check` does NOT catch this (it only
  flags version drift on packages already installed, not missing undeclared dependencies). If
  camera capture ever breaks again with this exact error, confirm `expo-file-system` is still in
  `package.json` and a clean prebuild (`npx expo prebuild --platform android --clean`) has run
  since.
- react-native-webview — added 2026-07-18 for SSO/OIDC login (`OidcLoginModal.tsx`, see SSO / OIDC
  login section above). Installed via `npx expo install`; linked and built cleanly (`npx expo
  install --check` clean, Gradle build succeeded) but **not exercised on a physical device** this
  session — no device was connected when this shipped.
- i18next, react-i18next, expo-localization — added 2026-07-18 for the Localization (i18n) feature
  above. Same as react-native-webview: linked and built cleanly, `npx expo install --check` clean,
  but not exercised on a physical device this session.

### Known issues / TODO
- No offline caching yet (Mealient had Room DB; we could add AsyncStorage caching later)
- Cookbook create/edit only sets name/description/public — no UI for the `queryFilterString`
  query-builder that newer Mealie cookbooks use to auto-populate recipes
- Unit system toggle only recognizes common US customary units (tsp/tbsp/cup/oz/lb/etc.) converted
  to metric — no true UK-imperial distinction, and unrecognized units pass through unchanged
- Step text renders embedded images but no other markdown/HTML (`src/lib/stepContent.ts`), and the
  PDF export leaves step images out

---

*Last updated: 2026-07-09*

### v1.11.0: accent color and rating prompt (from Play reviews)
- `ACCENTS` in `src/theme` now has five choices, picked in Settings, saved as `mealie_go.accent`. Orange stays the default.
- `src/lib/reviewPrompt.ts`: Play's in-app rating dialog is requested once, after the third time a recipe is cooked
  through in Cook Mode or added to a shopping list. Settings has a "Rate Mealie Go" row. `expo-store-review` is native,
  so run `npx expo prebuild --platform android` before the first build with it.
- Also in 1.11.0 (versionCode 43): add to meal plan from the recipe screen, edit a shopping item's quantity, and the
  servings chosen on a recipe carry over to the shopping list (`recipeIncrementQuantity`; the chip's ✕ removes
  the recipe with all its servings). Mealie's meal plan entries store no servings. Play reviews come in per language: query every language.

### v1.11.1: categories and meal plan servings
- `lib/categorize.ts` groups plain-text shopping lines under a food's category (display only). The edit dialog sets an
  item's own category.
- Meal plan servings live on the device (`lib/planServings.ts`), since Mealie stores none, and scale "From meal plan".
- Rounder `radius` tokens and a pill behind the active tab (Material 3 look, asked for in a review).

### v1.12.0: staying signed in (GitHub #14)
- A 401 makes `request()`/`requestMultipart()` sign in again with the saved password (`renewSession` in `mealieApi.ts`) and
  repeat the call once. Only for the signed-in user's own saved account, and only one try per expired token, because Mealie
  locks accounts after repeated wrong passwords. If the server can't be reached, the user stays signed in.
- Mealie before 3.25 puts no `iat` in its tokens, so those are refreshed at every launch.
- Settings > Sign-in > Auto sign-out (`lib/autoSignOut.ts`), off by default: signs out after the chosen hours/days without
  opening the app. The time away must be checked before `markActive()` resets it.
- SSO and API-token sessions have no saved password, so the server's `TOKEN_TIME` still limits them.
