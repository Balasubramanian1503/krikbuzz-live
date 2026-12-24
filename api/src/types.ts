import type { Request } from 'express';
export type AuthUser={id:string;email:string;name:string;role:'FAN'|'ADMIN'};
export type AuthedRequest=Request & {user?:AuthUser};