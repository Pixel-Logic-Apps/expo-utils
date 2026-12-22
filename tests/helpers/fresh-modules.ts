// Carrega arquivos de utils/ do zero, com relógio próprio: cada teste ganha o estado de módulo novo (o que o app tem ao abrir)
// e um tempo que só anda quando o teste manda. É para módulo com muito estado de sessão espalhado em arquivos (o convite das
// notificações), em que o mock.module do bun, global, não separa um teste do outro.
import {existsSync, readFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import ts from "typescript";

const UTILS = resolve(import.meta.dir, "../../utils");
const compiled = new Map<string, string>();

const compile = (file: string): string => {
    let js = compiled.get(file);
    if (js === undefined) {
        const compilerOptions = {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.React};
        js = ts.transpileModule(readFileSync(file, "utf8"), {compilerOptions, fileName: file}).outputText;
        compiled.set(file, js);
    }
    return js;
};

export const flush = async (rounds = 60): Promise<void> => {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
};

/** Relógio do teste. `paused`: os timers param, como no Android com a Activity pausada (a hora segue andando). */
export class Clock {
    now = 1_800_000_000_000;
    paused = false;
    private timers: {id: number; at: number; fn: () => void}[] = [];
    private sequence = 0;

    setTimeout = (fn: () => void, ms = 0): number => {
        this.timers.push({id: ++this.sequence, at: this.now + Math.max(0, ms), fn});
        return this.sequence;
    };

    clearTimeout = (id?: number): void => {
        this.timers = this.timers.filter((timer) => timer.id !== id);
    };

    async advance(ms: number): Promise<void> {
        const end = this.now + ms;
        await flush();
        for (;;) {
            const next = this.paused ? undefined : [...this.timers].sort((a, b) => a.at - b.at || a.id - b.id)[0];
            if (!next || next.at > end) break;
            this.now = Math.max(this.now, next.at);
            this.clearTimeout(next.id);
            next.fn();
            await flush();
        }
        this.now = end;
        await flush();
    }
}

/**
 * `load(arquivo)`: o módulo de utils/ (sem extensão), com tudo o que ele importa de utils/ carregado junto e uma vez só.
 * `mocks`: por nome do pacote ou do arquivo de utils/ (`./Utils`).
 */
export function freshModules(mocks: Record<string, any>, clock: Clock, globals: Record<string, any> = {}) {
    const cache = new Map<string, {exports: any}>();
    const load = (name: string): any => {
        const mocked = mocks[name.startsWith(".") ? name : `./${name}`] ?? mocks[name];
        if (mocked !== undefined) return mocked;
        const file = [".ts", ".tsx"].map((extension) => resolve(UTILS, name + extension)).find(existsSync);
        if (!file) throw new Error(`sem mock para "${name}"`);
        const ready = cache.get(file);
        if (ready) return ready.exports;
        const module = {exports: {} as any};
        cache.set(file, module);
        const run = new Function("require", "exports", "module", "setTimeout", "clearTimeout", "Date", "globalThis", "global", compile(file));
        const require = (id: string) => load(id.startsWith(".") ? `./${resolve(dirname(file), id).slice(UTILS.length + 1)}` : id);
        run(require, module.exports, module, clock.setTimeout, clock.clearTimeout, {now: () => clock.now}, globals, globals);
        return module.exports;
    };
    return load;
}
