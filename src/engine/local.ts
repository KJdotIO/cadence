/** Songs that are files on this computer. Their ids say so, and YouTube is
 *  never asked about them. */
export const LOCAL = 'local:';

export const isLocal = (id: string): boolean => id.startsWith(LOCAL);
