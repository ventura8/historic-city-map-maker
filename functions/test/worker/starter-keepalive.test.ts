/**
 * The POSIX starter's keep-alive under WSL (`docs/research/M7-local-worker.md`, *The keep-alive*): `sh hcm-worker.sh keepalive` over
 * stand-ins of `waitfor.exe`, `date` and `sleep`. WSL stops a Linux once no Windows program uses it, so the supervisor keeps one
 * waiting through the first interop socket that runs it; off WSL it does nothing.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { starterFile as file } from '../support/starter-file.js';

interface KeepaliveWorld {
    readonly exerciseTransitions?: boolean;
    /** Signal names another waitfor.exe on this Windows already waits for: Windows refuses a second wait on one. */
    readonly heldNames?: readonly string[];
    /** Whether /proc/version says WSL. */
    readonly wsl: boolean;
    /** The interop sockets in /run/WSL, each with whether Windows runs a program through it. */
    readonly sockets: Readonly<Record<string, boolean>>;
}

function transitionOnSleep(config: string, log: string, root: string): string {
    return [
        `case "$(grep -c '^sleep ' "${log}")" in`,
        `2) printf '[interop]\\r\\n enabled = false ; owner setting\\r\\n' >"${config}" ;;`,
        `4) echo live >"${root}/1_interop" ;;`,
        '5) kill -9 "$PPID" ;;',
        'esac',
    ].join('\n');
}

async function keepalive(world: KeepaliveWorld): Promise<{ readonly calls: readonly string[]; readonly output: string }> {
    const folder = mkdtempSync(join(tmpdir(), 'hcm-keepalive-'));
    const bin = join(folder, 'bin');
    const root = join(folder, 'wsl');
    const log = join(folder, 'calls.log');
    const clock = join(folder, 'clock');
    mkdirSync(bin);
    mkdirSync(root);
    writeFileSync(clock, '1000');
    for (const [socket, live] of Object.entries(world.sockets)) {
        writeFileSync(join(root, socket), live ? 'live' : '');
    }
    const held = join(folder, 'held');
    writeFileSync(held, (world.heldNames ?? []).map((name) => `${name}\n`).join(''));
    const proc = join(folder, 'version');
    writeFileSync(proc, world.wsl ? 'Linux version 6.6.87.2-microsoft-standard-WSL2\n' : 'Linux version 6.8.0-generic\n');
    const waitfor = join(folder, 'waitfor.exe');
    // A live socket waits (the clock moves 600 s; its second wait ends the supervisor); a refused one fails at once.
    const config = join(folder, 'wsl.conf');
    writeFileSync(config, '[automount]\nenabled=false\n[interop]\n# enabled=false\n');
    const onSleep = world.exerciseTransitions ? transitionOnSleep(config, log, root) : 'kill -9 "$PPID"';
    const tools: Readonly<Record<string, string>> = {
        date: `cat "${clock}"`,
        sleep: `echo "sleep $1" >>"${log}"\n${onSleep}`,
    };
    writeFileSync(
        waitfor,
        [
            '#!/bin/sh',
            `echo "waitfor $(basename "$WSL_INTEROP") $*" >>"${log}"`,
            '[ -s "$WSL_INTEROP" ] || exit 1',
            `grep -qx "$3" "${held}" && exit 1`,
            `echo "$3" >>"${held}"`,
            `echo $(($(cat "${clock}") + 600)) >"${clock}"`,
            world.exerciseTransitions
                ? ': >"$WSL_INTEROP"'
                : `[ "$(grep -c "^waitfor $(basename "$WSL_INTEROP")" "${log}")" -ge 2 ] && kill -9 "$PPID"`,
            'exit 1',
        ].join('\n'),
    );
    chmodSync(waitfor, 0o755);
    for (const [name, body] of Object.entries(tools)) {
        writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
        chmodSync(join(bin, name), 0o755);
    }
    const script = join(folder, 'hcm-worker.sh');
    writeFileSync(script, (await file('linux', 'install')).body);
    const run = spawnSync('/bin/sh', [script, 'keepalive'], {
        encoding: 'utf8',
        env: {
            PATH: `${bin}:/usr/bin:/bin`,
            HOME: folder,
            HCM_WSL_CONF: config,
            HCM_PROC_VERSION: proc,
            HCM_WSL_INTEROP_ROOT: root,
            HCM_WINDOWS_WAITFOR: waitfor,
        },
        timeout: 20_000,
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    // The supervisor's pid ends each wait's own name.
    return { calls: calls.map((call) => call.replace(/x\d+$/, 'x<pid>')), output: run.stdout };
}

describe("the starter's keep-alive under WSL", () => {
    it('happyPath_underWslAWindowsWaitHoldsTheLinuxThroughTheFirstSocketThatRunsIt @S-A143-HAPPY-WSL-KEEPALIVE', async () => {
        const { calls, output } = await keepalive({ wsl: true, sockets: { '1_interop': false, '2_interop': true } });

        const wait = (socket: string, second: number): string => `waitfor ${socket} /t 600 HcmWorkerKeepAlive${String(second)}x<pid>`;

        // A wait that lasted starts the next pass: the refused socket is tried again first, the live one holds again.
        expect(calls).toEqual([wait('1_interop', 1000), wait('2_interop', 1000), wait('1_interop', 1600), wait('2_interop', 1600)]);
        expect(output).not.toContain('keep-alive:');
    });

    it('happyPath_aWaitLeftByAnEarlierLinuxOrASecondKeepAliveNeverBlocksThisOne @S-A143-HAPPY-WSL-KEEPALIVE-SHARED', async () => {
        // The name every starter before this one waited for, still held on the Windows side.
        const { calls, output } = await keepalive({ wsl: true, sockets: { '1_interop': true }, heldNames: ['HcmWorkerKeepAlive'] });

        expect(calls).toHaveLength(2);
        expect(calls.every((call) => call.startsWith('waitfor '))).toBe(true);
        expect(output).not.toContain('keep-alive:');
    });

    it('logs each failure reason once, reports recovery and warns when the failure returns', async () => {
        const { output } = await keepalive({ wsl: true, sockets: { '1_interop': false }, exerciseTransitions: true });
        const unavailable = 'keep-alive: no Windows program could start through WSL,';
        const disabled = 'Set enabled=true under [interop], run wsl --shutdown from Windows';
        expect(output.trim().split('\n')).toEqual([
            expect.stringContaining(unavailable),
            expect.stringContaining(disabled),
            expect.stringContaining('Windows programs can run again'),
            expect.stringContaining(disabled),
        ]);
    });

    it('badPath_withoutInteropItSaysWslMayStopTheWorkerAndOffWslItDoesNothing @S-A143-BAD-WSL-KEEPALIVE', async () => {
        const refused = await keepalive({ wsl: true, sockets: { '1_interop': false } });

        expect(refused.calls).toEqual(['waitfor 1_interop /t 600 HcmWorkerKeepAlive1000x<pid>', 'sleep 60']);
        expect(refused.output).toContain('keep-alive: no Windows program could start through WSL');

        const linux = await keepalive({ wsl: false, sockets: { '2_interop': true } });

        expect(linux.calls).toEqual([]);
        expect(linux.output).toBe('');
    });
});
