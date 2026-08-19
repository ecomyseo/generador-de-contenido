/**
 * preload.js — puente seguro entre la interfaz y las funciones nativas de
 * Windows (dialogos de fichero, abrir carpetas, confirmaciones).
 *
 * La interfaz sigue siendo la misma que en modo navegador; cuando detecta
 * `window.appNativa` usa los dialogos NATIVOS en vez de los del navegador.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('appNativa', {
    native: true,
    pickFile: (filters) => ipcRenderer.invoke('pick-file', filters),
    pickMedia: (kind) => ipcRenderer.invoke('pick-media', kind),
    pickFolder: () => ipcRenderer.invoke('pick-folder'),
    saveProject: (nombre) => ipcRenderer.invoke('save-project', nombre),
    openProject: () => ipcRenderer.invoke('open-project'),
    openPath: (target) => ipcRenderer.invoke('open-path', target),
    confirm: (options) => ipcRenderer.invoke('confirm', options),
    info: () => ipcRenderer.invoke('app-info'),
    // El servidor corre dentro de este mismo proceso: reiniciar es relanzar
    // Electron, no matar el proceso (eso solo cerraria el programa).
    reiniciar: () => ipcRenderer.invoke('reiniciar-app'),
});
