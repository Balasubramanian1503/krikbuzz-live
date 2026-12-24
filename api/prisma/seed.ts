import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
const db = new PrismaClient();
async function main(){
 await db.match.upsert({where:{id:'demo'},update:{},create:{id:'demo',title:'India vs Australia · 1st T20I',teamA:'India',teamB:'Australia'}});
 await db.user.upsert({where:{email:'admin@krikbuzz.local'},update:{},create:{email:'admin@krikbuzz.local',name:'Krikbuzz Admin',passwordHash:await bcrypt.hash('DemoAdmin!2026',12),role:Role.ADMIN}});
 await db.user.upsert({where:{email:'fan@krikbuzz.local'},update:{},create:{email:'fan@krikbuzz.local',name:'Demo Fan',passwordHash:await bcrypt.hash('DemoFan!2026',12),role:Role.FAN}});
 console.log('Seeded demo match and local demo accounts.');
}
main().finally(()=>db.$disconnect());