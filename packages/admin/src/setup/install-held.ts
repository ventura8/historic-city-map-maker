import type { InstallTarget } from '@hcm/shared';

import type { SessionStore, SetupDeps } from './ports.js';

/** The update consent belongs to this project and admin release. Only target names survive a reload. */
export class HeldInstallTargets {
    readonly #session: SessionStore;
    readonly #key: string;
    targets: readonly InstallTarget[];

    constructor({ session, host }: SetupDeps) {
        this.#session = session;
        this.#key = `hcm:admin:install-held:${host.projectId}:${host.release}:${String(host.releaseTime ?? '')}`;
        this.targets = this.#read();
    }

    #read(): readonly InstallTarget[] {
        const saved = this.#session.get(this.#key)?.split(',') ?? [];
        return (['pipeline', 'site'] as const).filter((target) => saved.includes(target));
    }

    save(targets: readonly InstallTarget[]): void {
        this.targets = targets;
        this.#write(targets);
    }

    /** Keep each target in storage until its installer has checked for an existing build and handled submission. */
    finished(target: InstallTarget): void {
        this.#write(this.#read().filter((candidate) => candidate !== target));
    }

    #write(targets: readonly InstallTarget[]): void {
        if (targets.length > 0) {
            this.#session.set(this.#key, targets.join(','));
        } else {
            this.#session.remove(this.#key);
        }
    }
}
