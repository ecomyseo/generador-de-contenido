/**
 * jobs.js — cola de trabajos en segundo plano con progreso en vivo (SSE).
 * Las generaciones de video y los montajes tardan minutos: el navegador no
 * espera, se suscribe.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { EventEmitter } = require('events');
const errors = require('./errors');

const bus = new EventEmitter();
bus.setMaxListeners(0);

const jobs = new Map();
const queue = [];
let running = 0;
let MAX_PARALLEL = 2;
let counter = 0;

function setParallel(n) {
    MAX_PARALLEL = Math.max(1, Math.min(6, Number(n) || 2));
}

function emit(job) {
    bus.emit('update', publicJob(job));
}

function publicJob(job) {
    return {
        id: job.id,
        kind: job.kind,
        label: job.label,
        status: job.status,
        progress: job.progress,
        message: job.message,
        error: job.error,
        result: job.result,
        attempts: job.attempts,
        canRetry: ['error', 'cancelled'].includes(job.status),
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        endedAt: job.endedAt,
        meta: job.meta,
    };
}

/**
 * Encola un trabajo. `fn` recibe un objeto ctx con log() y progress().
 */
function enqueue({ kind, label, meta = {}, fn, priority = false }) {
    counter += 1;
    const job = {
        id: 'j' + counter,
        kind,
        label,
        meta,
        fn,
        status: 'queued',
        progress: 0,
        message: 'En cola',
        error: null,
        result: null,
        createdAt: Date.now(),
        startedAt: null,
        endedAt: null,
        cancelled: false,
        attempts: 0,
    };
    jobs.set(job.id, job);
    if (priority) {
        queue.unshift(job);
    } else {
        queue.push(job);
    }
    emit(job);
    setImmediate(pump);
    return publicJob(job);
}

function pump() {
    while (running < MAX_PARALLEL && queue.length) {
        const job = queue.shift();
        if (job.cancelled) {
            job.status = 'cancelled';
            job.endedAt = Date.now();
            emit(job);
            continue;
        }
        running += 1;
        job.status = 'running';
        job.attempts += 1;
        job.startedAt = Date.now();
        job.message = 'Trabajando...';
        emit(job);

        const ctx = {
            log: (message) => {
                job.message = String(message).slice(0, 300);
                emit(job);
            },
            progress: (value, message) => {
                job.progress = Math.max(0, Math.min(100, Math.round(value)));
                if (message) {
                    job.message = String(message).slice(0, 300);
                }
                emit(job);
            },
            isCancelled: () => job.cancelled,
        };

        Promise.resolve()
            .then(() => job.fn(ctx))
            .then((result) => {
                job.status = 'done';
                job.progress = 100;
                job.result = result || null;
                job.message = 'Terminado';
            })
            .catch((err) => {
                job.status = 'error';
                job.error = errors.explain(err);
                job.message = 'Error';
                console.error('[job ' + job.id + '] ' + errors.sinSecretos(job.error));
            })
            .then(() => {
                job.endedAt = Date.now();
                running -= 1;
                emit(job);
                setImmediate(pump);
            });
    }
}

/**
 * Vuelve a lanzar un trabajo que fallo, con los MISMOS parametros.
 * No se crea uno nuevo: se reutiliza el mismo, para que las operaciones que
 * guardan progreso (como la generacion de guiones) puedan reanudar en vez de
 * empezar de cero.
 */
function retry(id) {
    const job = jobs.get(id);
    if (!job) {
        throw new Error('Ese trabajo ya no existe.');
    }
    if (!['error', 'cancelled'].includes(job.status)) {
        throw new Error('Ese trabajo no ha fallado: no hay nada que reintentar.');
    }
    // Si por lo que sea siguiera en la cola, no se encola OTRA VEZ: se
    // ejecutaria dos veces a la vez sobre los mismos ficheros.
    if (queue.includes(job)) {
        throw new Error('Ese trabajo ya esta esperando en la cola.');
    }
    job.cancelled = false;
    job.status = 'queued';
    job.error = null;
    job.progress = 0;
    job.message = 'En cola (reintento ' + (job.attempts + 1) + ')';
    job.endedAt = null;
    queue.unshift(job);
    emit(job);
    setImmediate(pump);
    return publicJob(job);
}

function cancel(id) {
    const job = jobs.get(id);
    if (!job) {
        return false;
    }
    job.cancelled = true;
    if (job.status === 'queued') {
        // Se SACA de la cola. Si se queda dentro, pump() lo recogeria mas tarde
        // y, combinado con Reintentar, acabaria corriendo por duplicado.
        const i = queue.indexOf(job);
        if (i >= 0) {
            queue.splice(i, 1);
        }
        job.status = 'cancelled';
        job.endedAt = Date.now();
        emit(job);
    }
    return true;
}

function list(limit = 80) {
    return Array.from(jobs.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map(publicJob);
}

function get(id) {
    const job = jobs.get(id);
    return job ? publicJob(job) : null;
}

function clearFinished() {
    for (const [id, job] of jobs) {
        if (['done', 'error', 'cancelled'].includes(job.status)) {
            jobs.delete(id);
        }
    }
}

module.exports = { bus, enqueue, retry, cancel, list, get, clearFinished, setParallel };
