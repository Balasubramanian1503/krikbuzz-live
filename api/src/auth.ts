import type {NextFunction,Response} from 'express';
import jwt from 'jsonwebtoken';
import type {AuthedRequest,AuthUser} from './types.js';
const secret=()=>{const s=process.env.JWT_SECRET;if(!s||s.length<32)throw new Error('JWT_SECRET must be at least 32 characters');return s};
export function signToken(user:AuthUser){return jwt.sign(user,secret(),{expiresIn:'8h',issuer:'krikbuzz-live',audience:'krikbuzz-client'})}
export function requireAuth(req:AuthedRequest,res:Response,next:NextFunction){
 const token=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7):'';
 try{if(!token)throw new Error();req.user=jwt.verify(token,secret(),{issuer:'krikbuzz-live',audience:'krikbuzz-client'}) as AuthUser;next()}
 catch{return res.status(401).json({error:'Authentication required'})}
}
export function requireAdmin(req:AuthedRequest,res:Response,next:NextFunction){if(req.user?.role!=='ADMIN')return res.status(403).json({error:'Admin access required'});next()}