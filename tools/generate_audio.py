#!/usr/bin/env python3
"""Озвучка уроков нейросетевым голосом через edge-tts.

Проходит по всем урокам из content/index.json, берёт текст каждого шага
(код не читается, команды объясняются словами) и сохраняет mp3:

    audio/<урок>/<шаг>.mp3          голос Светланы (ru-RU-SvetlanaNeural)
    audio/<урок>/<шаг>.dmitry.mp3   голос Дмитрия  (ru-RU-DmitryNeural)

Уже готовые файлы, текст которых не менялся, пропускаются.

Установка:   pip install edge-tts
Запуск:      python tools/generate_audio.py
Только один: python tools/generate_audio.py --lesson git --voices svetlana
"""
import argparse
import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
AUDIO = ROOT / "audio"
MANIFEST = AUDIO / "manifest.json"  # какие файлы есть: его читает сайт
CACHE = AUDIO / "cache.json"  # отпечатки текстов: по ним видно, что изменилось
VOICES = {"svetlana": "ru-RU-SvetlanaNeural", "dmitry": "ru-RU-DmitryNeural"}

# ---------------------------------------------------------------------------
# Текст урока -> текст для голоса.
# Правила те же, что в js/core/markdown.js и js/core/speech.js.
# tests/run.mjs сверяет, что обе версии дают одинаковый результат.
# ---------------------------------------------------------------------------

DICT = {"phrases": {}, "words": {}, "symbols": {}}


def is_list(line):
    return re.match(r"\s*([-*]|\d+[.)])\s+", line) is not None


def cells(line):
    text = re.sub(r"^\||\|$", "", line.strip())
    out, code, link = [""], False, False
    for i, ch in enumerate(text):
        if ch == "`":
            code = not code
        if not code and text.startswith("[[", i):
            link = True
        if not code and text.startswith("]]", i):
            link = False
        if ch == "|" and not code and not link:
            out.append("")
        else:
            out[-1] += ch
    return [c.strip() for c in out]


def parse_markdown(source):
    lines = source if isinstance(source, list) else str(source or "").split("\n")
    blocks, i = [], 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        fence = re.match(r"^```(\w*)([^|]*)(?:\|(.*))?$", line)
        if fence:
            code = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                code.append(lines[i])
                i += 1
            i += 1
            blocks.append({"type": "code", "lang": fence[1] or "text", "say": (fence[3] or "").strip(), "code": "\n".join(code)})
            continue
        head = re.match(r"^(#{2,4})\s+(.*)$", line)
        if head:
            blocks.append({"type": "h", "text": head[2]})
            i += 1
            continue
        if line.startswith(">"):
            text = []
            while i < len(lines) and lines[i].startswith(">"):
                text.append(re.sub(r"^>\s?", "", lines[i]))
                i += 1
            text[0] = re.sub(r"^\[!(\w+)\]\s*", "", text[0])
            blocks.append({"type": "note", "text": " ".join(text)})
            continue
        if line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(cells(lines[i]))
                i += 1
            has_head = len(rows) > 1 and all(re.fullmatch(r":?-+:?", c) for c in rows[1])
            blocks.append({"type": "table", "rows": rows[2:] if has_head else rows})
            continue
        if is_list(line):
            ordered = re.match(r"\s*\d", line) is not None
            items = []
            while i < len(lines) and lines[i].strip():
                if is_list(lines[i]):
                    items.append(re.sub(r"^\s*([-*]|\d+[.)])\s+", "", lines[i]))
                elif re.match(r"\s+", lines[i]):
                    items[-1] += " " + lines[i].strip()
                else:
                    break
                i += 1
            blocks.append({"type": "list", "ordered": ordered, "items": items})
            continue
        text = []
        while i < len(lines) and lines[i].strip() and not re.match(r"(```|#{2,4}\s|>|\|)", lines[i]) and not is_list(lines[i]):
            text.append(lines[i].strip())
            i += 1
        blocks.append({"type": "p", "text": " ".join(text)})
    return blocks


def plain(text):
    text = re.sub(r"\[\[(?:[^\]|]+\|)?([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return re.sub(r"\*\*?", "", text)


def word_to_speech(word):
    whole = DICT["words"].get(word.lower())
    if whole:
        return whole
    parts = re.findall(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[А-ЯЁа-яё]+|[0-9]+(?:[.,][0-9]+)?", word)
    return " ".join(DICT["words"].get(p.lower(), p) for p in parts)


PATH_SIGNS = {"/": " слэш", "\\": " слэш", ".": " точка", "~": " тильда", ":": " двоеточие", "-": " дефис"}


def code_to_words(code):
    key = re.sub(r"[;:]$", "", code.strip())
    if key in DICT["phrases"]:
        return f" {DICT['phrases'][key]} "
    if re.match(r"(https?:|git@)", key):
        return " адрес на гитхабе "
    is_path = re.match(r"^[~\w.\\/:-]*[\w~.][\\/.][\w.\\/-]*$", key, re.A) is not None and not re.match(r"^[\d.]+$", key, re.A)
    ops = sorted(DICT["symbols"], key=lambda o: (-len(o), o))
    out, i = "", 0
    while i < len(key):
        rest = key[i:]
        word = re.match(r"[A-Za-zА-Яа-яЁё_]+", rest) or re.match(r"[0-9]+([.,][0-9]+)?", rest)
        if word:
            out += " " + word_to_speech(word[0])
            i += len(word[0])
            continue
        if is_path:
            if rest.startswith(".."):
                out += " две точки"
                i += 2
                continue
            out += PATH_SIGNS.get(rest[0], "")
            i += 1
            continue
        op = next((o for o in ops if rest.startswith(o)), None)
        if op:
            out += " " + DICT["symbols"][op]
        i += len(op) if op else 1
    return out + " "


def to_speech(text):
    parts = re.split(r"(`[^`]+`)", plain(str(text)))
    words = DICT["words"]
    out = "".join(
        code_to_words(p[1:-1]) if re.fullmatch(r"`.+`", p)
        else re.sub(r"\.?[A-Za-z][A-Za-z#+.]*[A-Za-z#+]|[A-Za-z]", lambda m: words.get(m[0].lower(), m[0]), p)
        for p in parts
    )
    out = re.sub(r"→|->", ", затем ", out).replace("−", "минус ").replace("×", " умножить на ")
    out = re.sub(r"[«»\"]", "", out)
    out = re.sub(r"\s+", " ", out)
    out = re.sub(r"\s+([,.!?:;])", r"\1", out)
    out = re.sub(r",\s*(?=[,.!?:;])", "", out)
    return re.sub(r"^[\s,]+", "", out).strip()


def bare(text):
    return re.sub(r"[;:,.]+$", "", to_speech(text))


CODE_NOTES = {"csharp": "Пример кода показан на экране.", "terminal": "Пример работы в терминале показан на экране.", "shapes": "Фигуры показаны на экране."}


def speech_of(block):
    kind = block["type"]
    if kind in ("p", "h", "note"):
        return to_speech(block["text"])
    if kind == "list":
        return ". ".join((f"{n}. " if block["ordered"] else "") + bare(t) for n, t in enumerate(block["items"], 1)) + "."
    if kind == "table":
        rows = []
        for row in block["rows"]:
            said = [c for c in map(bare, row) if c]
            if said:
                rows.append(f"{said[0]}: {', '.join(said[1:])}" if len(said) > 1 else said[0])
        return ". ".join(rows) + "."
    if block["say"]:
        return to_speech(block["say"])
    if block["lang"] == "flow":
        return "Посмотри на блок-схему. Проследи по стрелкам сверху вниз."
    if block["lang"] == "pipeline":
        steps = [bare(p.split("|")[0]) for p in re.split(r"->|\n", block["code"])]
        return ", затем ".join(s for s in steps if s) + "."
    return CODE_NOTES.get(block["lang"], "")


def step_text(step):
    """Весь текст шага для озвучки. Поле voice в уроке заменяет автоматический текст."""
    if step.get("voice"):
        voice = step["voice"]
        return " ".join(voice) if isinstance(voice, list) else voice
    said = [step["title"] + "."] + [speech_of(b) for b in parse_markdown(step["text"])]
    return "\n".join(s for s in said if s)


# ---------------------------------------------------------------------------
# Генерация
# ---------------------------------------------------------------------------


def read_json(path, default=None):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def load_steps(only=None):
    DICT.update(read_json(CONTENT / "pronunciation.json"))
    for name in read_json(CONTENT / "index.json")["lessons"]:
        lesson = read_json(CONTENT / "lessons" / name)
        if only and lesson["id"] not in only:
            continue
        for section in lesson["sections"]:
            for step in section["steps"]:
                yield lesson["id"], step["id"], step_text(step)


def file_name(lesson, step, voice):
    return f"{lesson}/{step}.mp3" if voice == "svetlana" else f"{lesson}/{step}.{voice}.mp3"


def fingerprint(text, voice):
    return hashlib.sha256(f"{VOICES[voice]}\n{text}".encode("utf-8")).hexdigest()[:20]


async def synthesize(edge_tts, text, voice, target, tries=4):
    target.parent.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".part")
    for attempt in range(1, tries + 1):
        try:
            await edge_tts.Communicate(text, VOICES[voice]).save(str(draft))
            if draft.stat().st_size < 1000:
                raise RuntimeError("получен пустой файл")
            draft.replace(target)
            return
        except Exception:
            draft.unlink(missing_ok=True)
            if attempt == tries:
                raise
            await asyncio.sleep(2 * attempt)


async def main():
    parser = argparse.ArgumentParser(description="Озвучка уроков через edge-tts")
    parser.add_argument("--voices", default="svetlana,dmitry", help="какие голоса: svetlana,dmitry")
    parser.add_argument("--lesson", action="append", help="id урока, можно указать несколько раз")
    parser.add_argument("--force", action="store_true", help="создать заново, даже если текст не менялся")
    parser.add_argument("--dry-run", action="store_true", help="показать, что будет создано, и выйти")
    parser.add_argument("--jobs", type=int, default=3, help="сколько файлов создавать одновременно")
    parser.add_argument("--print-texts", action="store_true", help="вывести тексты для голоса в JSON и выйти")
    args = parser.parse_args()

    steps = list(load_steps(args.lesson))
    if args.print_texts:
        json.dump({f"{l}/{s}": t for l, s, t in steps}, sys.stdout, ensure_ascii=False)
        return 0
    voices = [v.strip() for v in args.voices.split(",") if v.strip()]
    for v in voices:
        if v not in VOICES:
            parser.error(f"неизвестный голос {v}. Есть: {', '.join(VOICES)}")

    cache = read_json(CACHE, {})
    # Убираем озвучку шагов, которых в уроках больше нет.
    if not args.lesson:
        alive = {file_name(l, s, v) for l, s, _ in steps for v in VOICES}
        for name in [n for n in cache if n not in alive]:
            (AUDIO / name).unlink(missing_ok=True)
            del cache[name]
            print(f"удалён лишний файл {name}")

    todo = []
    for lesson, step, text in steps:
        for voice in voices:
            name = file_name(lesson, step, voice)
            mark = fingerprint(text, voice)
            if args.force or cache.get(name) != mark or not (AUDIO / name).exists():
                todo.append((name, text, voice, mark))
    total = len(steps) * len(voices)
    print(f"Шагов: {len(steps)}, голосов: {len(voices)}. Готово раньше: {total - len(todo)}, нужно создать: {len(todo)}.")
    if args.dry_run:
        for name, *_ in todo:
            print("  ", name)
        return 0

    failed = []
    if todo:
        try:
            import edge_tts
        except ImportError:
            print("Не установлена библиотека edge-tts. Выполни: pip install edge-tts")
            return 1
        gate = asyncio.Semaphore(max(1, args.jobs))
        done = 0

        async def work(name, text, voice, mark):
            nonlocal done
            async with gate:
                if len(failed) >= 8:
                    return  # сети, скорее всего, нет: не мучаем остальные файлы
                try:
                    await synthesize(edge_tts, text, voice, AUDIO / name)
                    cache[name] = mark
                    done += 1
                    print(f"[{done}/{len(todo)}] {name}")
                    if done % 10 == 0:
                        write_json(CACHE, cache)
                except Exception as error:
                    failed.append(name)
                    print(f"не получилось {name}: {type(error).__name__}: {error}")

        await asyncio.gather(*(work(*job) for job in todo))

    files = {}
    for name in sorted(cache):
        if (AUDIO / name).exists():
            stem, voice = (name[: -len(".dmitry.mp3")], "dmitry") if name.endswith(".dmitry.mp3") else (name[: -len(".mp3")], "svetlana")
            files.setdefault(stem, {})[voice] = name
    write_json(CACHE, cache)
    write_json(MANIFEST, {"files": files})
    if failed:
        print(f"\nНе создано файлов: {len(failed)}. Проверь интернет и запусти скрипт ещё раз: готовое он пропустит.")
        return 1
    print("\nОзвучка готова. Добавь папку audio в коммит: git add audio")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
