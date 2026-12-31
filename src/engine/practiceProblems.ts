/*
 * The short coding problems of Practice. They are Vulgr's own, not copied from a problem site,
 * and each is a pattern that turns up in real code: a cache, a queue order, a rate limit.
 *
 * A problem is one pure function over JSON values, so the same tests check every language.
 * Names are camelCase here and become snake_case in Python; types are written in TypeScript.
 */

export type PracticeText = { en: string; tr: string };

export interface PracticeProblem {
  id: string;
  level: 'easy' | 'medium';
  title: PracticeText;
  /** Plain text; `backticks` mark code. */
  body: PracticeText;
  hint: PracticeText;
  /** How it is solved and where the pattern turns up; shown once it's solved or given up. */
  idea: PracticeText;
  fn: string;
  params: Array<[name: string, type: string]>;
  returns: string;
  /** The first two double as the examples under the problem. */
  tests: Array<{ args: unknown[]; expected: unknown }>;
  /** Function bodies; the JavaScript one is valid strict TypeScript too. */
  solution: { js: string; py: string };
}

/** In the order a newcomer gets them. */
export const PRACTICE_PROBLEMS: PracticeProblem[] = [
  {
    id: 'first-repeat',
    level: 'easy',
    title: { en: 'First repeated id', tr: 'İlk tekrar eden kimlik' },
    body: {
      en: 'Event ids arrive in order in `ids`. Return the first id that shows up for a second time, or an empty string when every id is different.',
      tr: 'Olay kimlikleri `ids` içinde sırayla geliyor. İkinci kez görünen ilk kimliği döndür; hepsi farklıysa boş metin döndür.',
    },
    hint: {
      en: 'Walk the list once and remember what you have already seen. Which structure answers "have I seen this?" without searching?',
      tr: 'Listeyi bir kez gez ve gördüklerini hatırla. "Bunu gördüm mü?" sorusunu arama yapmadan hangi yapı yanıtlar?',
    },
    idea: {
      en: 'A set makes each check constant time, so one pass is enough. The same pattern drops webhooks that are delivered twice.',
      tr: 'Küme her kontrolü sabit sürede yapar, tek geçiş yeter. İki kez teslim edilen webhook\'ları elemek de aynı desendir.',
    },
    fn: 'firstRepeat',
    params: [['ids', 'string[]']],
    returns: 'string',
    tests: [
      { args: [['a', 'b', 'c', 'b', 'a']], expected: 'b' },
      { args: [['x', 'y', 'z']], expected: '' },
      { args: [[]], expected: '' },
      { args: [['q', 'q']], expected: 'q' },
      { args: [['run-1', 'run-2', 'run-3', 'run-3', 'run-1']], expected: 'run-3' },
    ],
    solution: {
      js: `const seen = new Set();
for (const id of ids) {
  if (seen.has(id)) return id;
  seen.add(id);
}
return '';`,
      py: `seen = set()
for item in ids:
    if item in seen:
        return item
    seen.add(item)
return ""`,
    },
  },
  {
    id: 'balanced-brackets',
    level: 'easy',
    title: { en: 'Balanced brackets', tr: 'Dengeli parantezler' },
    body: {
      en: 'Return whether every `(`, `[` and `{` in `code` is closed by its own kind, in the right order. Ignore all other characters.',
      tr: '`code` içindeki her `(`, `[` ve `{` kendi türüyle ve doğru sırada kapanıyor mu, döndür. Diğer karakterleri yok say.',
    },
    hint: {
      en: 'The bracket opened last must be closed first. Which structure gives back the last thing you put in?',
      tr: 'En son açılan parantez ilk kapanmalı. Son koyduğunu ilk geri veren yapı hangisi?',
    },
    idea: {
      en: 'A stack holds the open brackets; a closing one must match its top, and nothing may be left at the end. Parsers and editors track nesting this way.',
      tr: 'Açık parantezler bir yığında durur; kapanan, en üsttekiyle eşleşmeli ve sonda hiçbir şey kalmamalı. Ayrıştırıcılar ve editörler iç içeliği böyle izler.',
    },
    fn: 'isBalanced',
    params: [['code', 'string']],
    returns: 'boolean',
    tests: [
      { args: ['run(items[0], { retry: true })'], expected: true },
      { args: ['(]'], expected: false },
      { args: [''], expected: true },
      { args: ['if (a) { b['], expected: false },
      { args: ['([)]'], expected: false },
      { args: [')('], expected: false },
    ],
    solution: {
      js: `const pairs = new Map([[')', '('], [']', '['], ['}', '{']]);
const open = [];
for (const ch of code) {
  if ('([{'.includes(ch)) open.push(ch);
  else if (pairs.has(ch) && open.pop() !== pairs.get(ch)) return false;
}
return open.length === 0;`,
      py: `pairs = {")": "(", "]": "[", "}": "{"}
open_brackets = []
for ch in code:
    if ch in "([{":
        open_brackets.append(ch)
    elif ch in pairs:
        if not open_brackets or open_brackets.pop() != pairs[ch]:
            return False
return not open_brackets`,
    },
  },
  {
    id: 'count-extensions',
    level: 'easy',
    title: { en: 'Files by extension', tr: 'Uzantıya göre dosyalar' },
    body: {
      en: 'Count the files in `paths` by extension: the part after the last dot of the file name. Files without one, and dotfiles such as `.env`, count under the empty string.',
      tr: '`paths` içindeki dosyaları uzantıya göre say: dosya adındaki son noktadan sonrası. Uzantısı olmayanlar ve `.env` gibi noktayla başlayanlar boş metin altında sayılır.',
    },
    hint: {
      en: 'Cut the folder off first: a dot in a folder name must not count. Then look at where the last dot of the name is.',
      tr: 'Önce klasörü at: klasör adındaki nokta sayılmamalı. Sonra adın son noktasının nerede olduğuna bak.',
    },
    idea: {
      en: 'Reduce each item to a key, then count per key in a map. Every "group by" is this. The traps are the edges: a dot in a folder name, a dot in first place.',
      tr: 'Her öğeyi bir anahtara indir, sonra anahtar başına say. Her "group by" budur. Tuzaklar uçlarda: klasör adındaki nokta ve en baştaki nokta.',
    },
    fn: 'countExtensions',
    params: [['paths', 'string[]']],
    returns: 'Record<string, number>',
    tests: [
      { args: [['src/app.ts', 'src/main.ts', 'README.md']], expected: { ts: 2, md: 1 } },
      { args: [['.env', 'Makefile', 'a/b.test.ts']], expected: { '': 2, ts: 1 } },
      { args: [[]], expected: {} },
      { args: [['v1.2/notes', 'v1.2/notes.txt']], expected: { '': 1, txt: 1 } },
    ],
    solution: {
      js: `const counts = new Map();
for (const path of paths) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1) : '';
  counts.set(ext, (counts.get(ext) ?? 0) + 1);
}
return Object.fromEntries(counts);`,
      py: `counts = {}
for path in paths:
    name = path.split("/")[-1]
    dot = name.rfind(".")
    ext = name[dot + 1:] if dot > 0 else ""
    counts[ext] = counts.get(ext, 0) + 1
return counts`,
    },
  },
  {
    id: 'apply-events',
    level: 'easy',
    title: { en: 'State from events', tr: 'Olaylardan durum' },
    body: {
      en: 'Each event is `[type, id]`. `add` creates a task as `open`, `done` marks it `done`, `remove` deletes it. Adding a task that exists, or touching one that does not, changes nothing. Return the final status of each task.',
      tr: 'Her olay `[type, id]` biçiminde. `add` görevi `open` olarak ekler, `done` onu `done` yapar, `remove` siler. Var olan görevi eklemek ya da olmayana dokunmak hiçbir şeyi değiştirmez. Her görevin son durumunu döndür.',
    },
    hint: {
      en: 'Keep one map of id to status and apply the events in order. Check whether the id exists before each change.',
      tr: 'Kimlikten duruma tek bir eşleme tut ve olayları sırayla uygula. Her değişiklikten önce kimliğin var olup olmadığına bak.',
    },
    idea: {
      en: 'State is a fold over events: the idea behind reducers and event sourcing. Ignoring events that don\'t apply makes replaying them safe.',
      tr: 'Durum, olayların sırayla katlanmasıdır; reducer\'ların ve event sourcing\'in fikri budur. Uymayan olayları yok saymak, tekrar oynatmayı güvenli kılar.',
    },
    fn: 'applyEvents',
    params: [['events', 'string[][]']],
    returns: 'Record<string, string>',
    tests: [
      { args: [[['add', 'a'], ['add', 'b'], ['done', 'a']]], expected: { a: 'done', b: 'open' } },
      { args: [[['add', 'a'], ['done', 'a'], ['add', 'a']]], expected: { a: 'done' } },
      { args: [[['done', 'x'], ['remove', 'y']]], expected: {} },
      { args: [[['add', 'a'], ['done', 'a'], ['remove', 'a'], ['add', 'a']]], expected: { a: 'open' } },
      { args: [[]], expected: {} },
    ],
    solution: {
      js: `const state = new Map();
for (const [type, id] of events) {
  if (type === 'add' && !state.has(id)) state.set(id, 'open');
  else if (type === 'done' && state.has(id)) state.set(id, 'done');
  else if (type === 'remove') state.delete(id);
}
return Object.fromEntries(state);`,
      py: `state = {}
for kind, task in events:
    if kind == "add":
        state.setdefault(task, "open")
    elif kind == "done" and task in state:
        state[task] = "done"
    elif kind == "remove":
        state.pop(task, None)
return state`,
    },
  },
  {
    id: 'first-at-least',
    level: 'easy',
    title: { en: 'First value at least', tr: 'En az bu kadar olan ilk değer' },
    body: {
      en: '`values` is sorted from small to large. Return the index of the first value that is at least `target`, or the length of the list when there is none. Aim for fewer steps than looking at every value.',
      tr: '`values` küçükten büyüğe sıralı. En az `target` kadar olan ilk değerin sırasını döndür; yoksa listenin uzunluğunu döndür. Her değere tek tek bakmaktan daha az adım hedefle.',
    },
    hint: {
      en: 'Look at the middle value: it tells you which half can be thrown away. Keep the middle itself when it could be the answer.',
      tr: 'Ortadaki değere bak: hangi yarının atılabileceğini söyler. Ortadaki yanıt olabilecekse onu elde tut.',
    },
    idea: {
      en: 'Binary search over a half-open range [low, high): when they meet, that is the answer. Finding the first bad commit (git bisect) is the same search.',
      tr: 'Yarı açık [low, high) aralığında ikili arama: ikisi buluşunca yanıt orasıdır. İlk bozuk commit\'i bulmak (git bisect) aynı aramadır.',
    },
    fn: 'firstAtLeast',
    params: [['values', 'number[]'], ['target', 'number']],
    returns: 'number',
    tests: [
      { args: [[1, 3, 5, 7], 4], expected: 2 },
      { args: [[1, 3, 3, 3, 9], 3], expected: 1 },
      { args: [[], 5], expected: 0 },
      { args: [[1, 2, 3], 10], expected: 3 },
      { args: [[4, 5, 6], 1], expected: 0 },
    ],
    solution: {
      js: `let low = 0;
let high = values.length;
while (low < high) {
  const middle = Math.floor((low + high) / 2);
  if (values[middle] >= target) high = middle;
  else low = middle + 1;
}
return low;`,
      py: `low, high = 0, len(values)
while low < high:
    middle = (low + high) // 2
    if values[middle] >= target:
        high = middle
    else:
        low = middle + 1
return low`,
    },
  },
  {
    id: 'folder-sizes',
    level: 'easy',
    title: { en: 'Folder sizes', tr: 'Klasör boyutları' },
    body: {
      en: '`files` maps a file path to its size. Return the total size of every folder, subfolders included. Files at the top level belong to no folder.',
      tr: '`files` dosya yolunu boyutuna eşler. Alt klasörler dahil her klasörün toplam boyutunu döndür. En üst düzeydeki dosyalar hiçbir klasöre ait değildir.',
    },
    hint: {
      en: '`a/b/c.ts` adds its size to `a` and to `a/b`. Split the path and build each parent from it.',
      tr: '`a/b/c.ts` boyutunu hem `a` hem `a/b` klasörüne ekler. Yolu böl ve her üst klasörü ondan kur.',
    },
    idea: {
      en: 'Each file reports to all of its ancestors, so no tree has to be built. Coverage reports and disk usage tools add up the same way.',
      tr: 'Her dosya bütün üst klasörlerine kendini bildirir, ağaç kurmak gerekmez. Kapsam raporları ve disk kullanım araçları da böyle toplar.',
    },
    fn: 'folderSizes',
    params: [['files', 'Record<string, number>']],
    returns: 'Record<string, number>',
    tests: [
      { args: [{ 'src/app.ts': 10, 'src/ui/button.ts': 5, 'README.md': 3 }], expected: { src: 15, 'src/ui': 5 } },
      { args: [{ 'a/b/c/d.txt': 1 }], expected: { a: 1, 'a/b': 1, 'a/b/c': 1 } },
      { args: [{}], expected: {} },
      { args: [{ 'x.ts': 4 }], expected: {} },
      { args: [{ 'a/x': 2, 'b/x': 3, 'a/y': 4 }], expected: { a: 6, b: 3 } },
    ],
    solution: {
      js: `const totals = new Map();
for (const [path, size] of Object.entries(files)) {
  const parts = path.split('/');
  for (let depth = 1; depth < parts.length; depth++) {
    const folder = parts.slice(0, depth).join('/');
    totals.set(folder, (totals.get(folder) ?? 0) + size);
  }
}
return Object.fromEntries(totals);`,
      py: `totals = {}
for path, size in files.items():
    parts = path.split("/")
    for depth in range(1, len(parts)):
        folder = "/".join(parts[:depth])
        totals[folder] = totals.get(folder, 0) + size
return totals`,
    },
  },
  {
    id: 'merge-ranges',
    level: 'medium',
    title: { en: 'Merge changed lines', tr: 'Değişen satırları birleştir' },
    body: {
      en: 'Each range is `[start, end]`, both ends included, in any order. Merge the ones that overlap or touch (`[1, 3]` and `[4, 6]` become `[1, 6]`) and return them sorted by start.',
      tr: 'Her aralık `[start, end]` biçiminde, iki uç da dahil, sıra karışık. Çakışan ya da bitişik olanları birleştir (`[1, 3]` ile `[4, 6]`, `[1, 6]` olur) ve başlangıca göre sıralı döndür.',
    },
    hint: {
      en: 'Once sorted by start, a range can only merge with the last one you kept. Watch the case where one range sits inside another.',
      tr: 'Başlangıca göre sıralayınca bir aralık yalnızca elinde tuttuğun son aralıkla birleşebilir. Birinin diğerinin içinde kaldığı duruma dikkat et.',
    },
    idea: {
      en: 'Sort, then sweep once, growing the last range or starting a new one. Diff views and calendars merge blocks like this.',
      tr: 'Sırala, sonra bir kez süpür: ya son aralığı büyüt ya yenisini başlat. Diff görünümleri ve takvimler blokları böyle birleştirir.',
    },
    fn: 'mergeRanges',
    params: [['ranges', 'number[][]']],
    returns: 'number[][]',
    tests: [
      { args: [[[8, 10], [1, 3], [2, 5]]], expected: [[1, 5], [8, 10]] },
      { args: [[[1, 3], [4, 6]]], expected: [[1, 6]] },
      { args: [[]], expected: [] },
      { args: [[[1, 10], [2, 3]]], expected: [[1, 10]] },
      { args: [[[5, 5], [1, 1], [3, 3]]], expected: [[1, 1], [3, 3], [5, 5]] },
    ],
    solution: {
      js: `const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
const merged = [];
for (const [start, end] of sorted) {
  const last = merged[merged.length - 1];
  if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
  else merged.push([start, end]);
}
return merged;`,
      py: `merged = []
for start, end in sorted(ranges):
    if merged and start <= merged[-1][1] + 1:
        merged[-1][1] = max(merged[-1][1], end)
    else:
        merged.append([start, end])
return merged`,
    },
  },
  {
    id: 'longest-unique-run',
    level: 'medium',
    title: { en: 'Longest run without repeats', tr: 'Tekrarsız en uzun dizi' },
    body: {
      en: 'Return the length of the longest stretch of neighbouring items in `items` in which nothing repeats.',
      tr: '`items` içinde yan yana duran ve hiçbiri tekrar etmeyen öğelerden oluşan en uzun parçanın uzunluğunu döndür.',
    },
    hint: {
      en: 'Keep a window that is free of repeats. When an item is already in it, move the start just past where that item was last seen, and never backwards.',
      tr: 'İçinde tekrar olmayan bir pencere tut. Öğe zaten içindeyse başlangıcı onun son görüldüğü yerin hemen sonrasına taşı; asla geriye gitme.',
    },
    idea: {
      en: 'A sliding window: each item enters once and the start only moves forward, so one pass is enough. Useful whenever you need the best contiguous part.',
      tr: 'Kayan pencere: her öğe bir kez girer, başlangıç yalnızca ileri gider, tek geçiş yeter. En iyi bitişik parçayı aradığın her yerde işe yarar.',
    },
    fn: 'longestUniqueRun',
    params: [['items', 'string[]']],
    returns: 'number',
    tests: [
      { args: [['a', 'b', 'a', 'c', 'd']], expected: 4 },
      { args: [['a', 'a', 'a']], expected: 1 },
      { args: [[]], expected: 0 },
      { args: [['a', 'b', 'b', 'a']], expected: 2 },
      { args: [['x', 'y', 'z']], expected: 3 },
    ],
    solution: {
      js: `const lastSeen = new Map();
let start = 0;
let best = 0;
for (let i = 0; i < items.length; i++) {
  start = Math.max(start, (lastSeen.get(items[i]) ?? -1) + 1);
  lastSeen.set(items[i], i);
  best = Math.max(best, i - start + 1);
}
return best;`,
      py: `last_seen = {}
start = best = 0
for i, item in enumerate(items):
    start = max(start, last_seen.get(item, -1) + 1)
    last_seen[item] = i
    best = max(best, i - start + 1)
return best`,
    },
  },
  {
    id: 'rate-limit',
    level: 'medium',
    title: { en: 'Rate limiter', tr: 'Hız sınırlayıcı' },
    body: {
      en: 'Requests arrive at `times` (milliseconds, in order). Accept one when fewer than `limit` accepted requests are less than `windowMs` old. Rejected requests do not count. Return the answer for each request.',
      tr: 'İstekler `times` anlarında geliyor (milisaniye, sıralı). `windowMs` süresinden yeni kabul edilmiş istek sayısı `limit` değerinden azsa isteği kabul et. Reddedilenler sayılmaz. Her istek için yanıtı döndür.',
    },
    hint: {
      en: 'Remember only the accepted times. Before each request, let go of the ones that are too old.',
      tr: 'Yalnızca kabul edilen anları tut. Her istekten önce fazla eskiyenleri bırak.',
    },
    idea: {
      en: 'A queue of accepted times; old ones leave at the front, new ones join at the back. API gateways call this a sliding window log.',
      tr: 'Kabul edilen anların kuyruğu: eskiler önden çıkar, yeniler arkaya eklenir. API geçitleri buna kayan pencere günlüğü der.',
    },
    fn: 'rateLimit',
    params: [['times', 'number[]'], ['limit', 'number'], ['windowMs', 'number']],
    returns: 'boolean[]',
    tests: [
      { args: [[0, 10, 20, 100], 2, 100], expected: [true, true, false, true] },
      { args: [[0, 99, 100], 1, 100], expected: [true, false, true] },
      { args: [[], 3, 50], expected: [] },
      { args: [[5, 5, 5], 2, 10], expected: [true, true, false] },
      { args: [[0, 50, 100, 120, 160], 2, 100], expected: [true, true, true, false, true] },
    ],
    solution: {
      js: `const accepted = [];
const answers = [];
let oldest = 0;
for (const time of times) {
  while (oldest < accepted.length && accepted[oldest] <= time - windowMs) oldest++;
  const ok = accepted.length - oldest < limit;
  if (ok) accepted.push(time);
  answers.push(ok);
}
return answers;`,
      py: `from collections import deque

accepted = deque()
answers = []
for time in times:
    while accepted and accepted[0] <= time - window_ms:
        accepted.popleft()
    ok = len(accepted) < limit
    if ok:
        accepted.append(time)
    answers.append(ok)
return answers`,
    },
  },
  {
    id: 'import-distance',
    level: 'medium',
    title: { en: 'Import distance', tr: 'Import uzaklığı' },
    body: {
      en: '`imports` maps a file to the files it imports. Return the fewest imports it takes to get from `start` to `target`: 0 when they are the same file, -1 when it cannot be reached. Files may import each other in a circle.',
      tr: '`imports` bir dosyayı import ettiği dosyalara eşler. `start` dosyasından `target` dosyasına en az kaç import ile ulaşıldığını döndür: aynı dosyaysa 0, ulaşılamıyorsa -1. Dosyalar birbirini döngüsel import edebilir.',
    },
    hint: {
      en: 'Visit everything one step away, then everything two steps away. Mark files as you add them, so a circle cannot trap you.',
      tr: 'Önce bir adım uzaktakileri, sonra iki adım uzaktakileri gez. Dosyaları eklerken işaretle ki döngüye takılma.',
    },
    idea: {
      en: 'Breadth-first search: the first time you reach a file is by a shortest path. Bundlers and "what does this change affect" tools walk the same graph.',
      tr: 'Enine arama: bir dosyaya ilk ulaştığın yol en kısa yoldur. Paketleyiciler ve "bu değişiklik neyi etkiler" araçları aynı grafı gezer.',
    },
    fn: 'importDistance',
    params: [['imports', 'Record<string, string[]>'], ['start', 'string'], ['target', 'string']],
    returns: 'number',
    tests: [
      { args: [{ app: ['ui', 'api'], ui: ['theme'], api: ['db'], db: ['theme'] }, 'app', 'theme'], expected: 2 },
      { args: [{ a: ['b'], b: ['a'] }, 'a', 'c'], expected: -1 },
      { args: [{}, 'a', 'a'], expected: 0 },
      { args: [{ a: ['b', 'c'], b: ['d'], c: ['e'], d: ['f'], e: ['f'] }, 'a', 'f'], expected: 3 },
      { args: [{ a: ['b'] }, 'b', 'a'], expected: -1 },
    ],
    solution: {
      js: `const distance = new Map([[start, 0]]);
const queue = [start];
for (const file of queue) {
  const steps = distance.get(file) ?? 0;
  if (file === target) return steps;
  for (const next of imports[file] ?? []) {
    if (distance.has(next)) continue;
    distance.set(next, steps + 1);
    queue.push(next);
  }
}
return -1;`,
      py: `from collections import deque

distance = {start: 0}
queue = deque([start])
while queue:
    file = queue.popleft()
    if file == target:
        return distance[file]
    for following in imports.get(file, []):
        if following not in distance:
            distance[following] = distance[file] + 1
            queue.append(following)
return -1`,
    },
  },
  {
    id: 'task-order',
    level: 'medium',
    title: { en: 'Task order', tr: 'Görev sırası' },
    body: {
      en: 'There are `count` tasks, numbered from 0. Each `[a, b]` in `deps` means task `a` needs task `b` first. Return an order that respects this, always taking the smallest task that is ready. Return an empty list when the tasks wait on each other in a circle.',
      tr: '0\'dan başlayarak numaralanmış `count` görev var. `deps` içindeki her `[a, b]`, `a` görevinin önce `b` görevine ihtiyacı olduğunu söyler. Buna uyan bir sıra döndür; her adımda hazır olan en küçük görevi al. Görevler birbirini döngüsel bekliyorsa boş liste döndür.',
    },
    hint: {
      en: 'A task is ready when everything it needs is done. What does it mean if tasks are left but none is ready?',
      tr: 'İhtiyaç duyduğu her şey bitince görev hazırdır. Görev kaldıysa ama hiçbiri hazır değilse bu ne demek?',
    },
    idea: {
      en: 'A topological sort: take a ready task, mark it done, repeat; nothing ready means a cycle. For big graphs, count open dependencies instead of rescanning. Build tools and Vulgr\'s Orchestrator order work like this.',
      tr: 'Topolojik sıralama: hazır görevi al, bitti say, tekrarla; hazır görev yoksa döngü vardır. Büyük graflarda yeniden taramak yerine açık bağımlılıkları say. Derleme araçları ve Vulgr\'ın Orkestratör\'ü işi böyle sıralar.',
    },
    fn: 'taskOrder',
    params: [['count', 'number'], ['deps', 'number[][]']],
    returns: 'number[]',
    tests: [
      { args: [4, [[0, 2], [1, 0], [3, 1]]], expected: [2, 0, 1, 3] },
      { args: [2, [[0, 1], [1, 0]]], expected: [] },
      { args: [3, []], expected: [0, 1, 2] },
      { args: [5, [[0, 4], [1, 4], [2, 3]]], expected: [3, 2, 4, 0, 1] },
      { args: [3, [[1, 2], [2, 1]]], expected: [] },
      { args: [0, []], expected: [] },
    ],
    solution: {
      js: `const done = new Set();
const order = [];
while (order.length < count) {
  let next = -1;
  for (let task = 0; task < count && next < 0; task++) {
    if (done.has(task)) continue;
    if (deps.every(([a, b]) => a !== task || done.has(b))) next = task;
  }
  if (next < 0) return [];
  done.add(next);
  order.push(next);
}
return order;`,
      py: `import heapq

needs = [0] * count
unlocks = [[] for _ in range(count)]
for a, b in deps:
    needs[a] += 1
    unlocks[b].append(a)
ready = [task for task in range(count) if needs[task] == 0]
order = []
while ready:
    task = heapq.heappop(ready)
    order.append(task)
    for following in unlocks[task]:
        needs[following] -= 1
        if needs[following] == 0:
            heapq.heappush(ready, following)
return order if len(order) == count else []`,
    },
  },
  {
    id: 'lru-cache',
    level: 'medium',
    title: { en: 'Least recently used cache', tr: 'En eski kullanılanı atan önbellek' },
    body: {
      en: 'Run `ops` on an empty cache that holds `capacity` keys. `[key]` reads, `[key, value]` writes. Reading and writing both make a key the most recent. When a write goes over capacity, drop the least recently used key. Return the result of each read, -1 when the key is missing.',
      tr: '`capacity` anahtar tutan boş bir önbellekte `ops` işlemlerini çalıştır. `[key]` okur, `[key, value]` yazar. Okumak da yazmak da anahtarı en yeni yapar. Yazma kapasiteyi aşarsa en uzun süredir kullanılmayanı at. Her okumanın sonucunu döndür; anahtar yoksa -1.',
    },
    hint: {
      en: 'You need lookup by key and an order of use. Does your language have a map that remembers insertion order?',
      tr: 'Anahtarla arama ve kullanım sırası gerekiyor. Dilinde ekleme sırasını hatırlayan bir eşleme var mı?',
    },
    idea: {
      en: 'An ordered map does both: removing and re-adding a key makes it the newest, and the first key is the oldest. Without one, pair a map with a linked list.',
      tr: 'Sıralı eşleme ikisini de yapar: anahtarı silip yeniden eklemek onu en yeni yapar, ilk anahtar en eskidir. Yoksa eşlemeyi bağlı listeyle birlikte kullan.',
    },
    fn: 'lruCache',
    params: [['capacity', 'number'], ['ops', 'number[][]']],
    returns: 'number[]',
    tests: [
      { args: [2, [[1, 10], [2, 20], [1], [3, 30], [2], [1]]], expected: [10, -1, 10] },
      { args: [1, [[1, 10], [2, 20], [1], [2]]], expected: [-1, 20] },
      { args: [2, []], expected: [] },
      { args: [2, [[1, 1], [2, 2], [1, 5], [3, 3], [1], [2]]], expected: [5, -1] },
      { args: [3, [[7]]], expected: [-1] },
      { args: [2, [[1, 0], [1]]], expected: [0] },
    ],
    solution: {
      js: `const cache = new Map();
const reads = [];
for (const [key, value] of ops) {
  const isRead = value === undefined;
  if (isRead && !cache.has(key)) {
    reads.push(-1);
    continue;
  }
  const current = isRead ? cache.get(key) : value;
  cache.delete(key);
  cache.set(key, current);
  if (isRead) reads.push(current);
  if (cache.size > capacity) cache.delete(cache.keys().next().value);
}
return reads;`,
      py: `from collections import OrderedDict

cache = OrderedDict()
reads = []
for key, *value in ops:
    if value:
        cache[key] = value[0]
    elif key not in cache:
        reads.append(-1)
        continue
    else:
        reads.append(cache[key])
    cache.move_to_end(key)
    if len(cache) > capacity:
        cache.popitem(last=False)
return reads`,
    },
  },
];
