export const JOBS_PER_HOUR = 10; // searches; bounds CPU and the cost of the vector call
export const RERANKS_PER_HOUR = 3; // searches ordered by the model, per visitor; past it the order comes without the model
export const JOBS_MAX = 5;
export const MIN_ROLE_CHARS = 2;
export const MAX_ROLE_CHARS = 80;
export const MIN_ROLE_TITLES = 3; // a word is a job word when this many titles hold it
export const POOL = 20; // candidates the model grades
// Model time of one search: the page gives up at 30 s. The slowest of 24 test calls took 3.2 s.
export const SEARCH_DEADLINE_MS = 15000;
export const EMBED_TIMEOUT_MS = 3000;
export const RERANK_ATTEMPT_MS = 8000;
export const RERANK_RETRIES = 1;
export const EMBED_CHARS = 20000; // Titan takes 8,192 tokens; the densest of our 6,198 postings has 2.6 characters a token

export const ERROR_FORMAT = 'Send JSON with "cv" and, optionally, "role". / Envía JSON con "cv" y, si quieres, "role".';
export const ERROR_RATE = "You searched too many times. Come back in an hour. / Buscaste demasiadas veces. Vuelve en una hora.";
export const ERROR_NO_SNAPSHOT = "The job list is not available now. / La lista de ofertas no está disponible ahora.";

// Place words that decide whether a CV's place line is abroad, lower case and without accents, matched against a whole part
// of the line. Country names that are also Colombian towns are left out (Armenia, Argelia, Montenegro, Palestina, Líbano, Jordán).
const set = (s: string) => new Set(s.split(","));
export const FOREIGN_COUNTRIES = set(
  "argentina,australia,austria,belgium,belgica,bolivia,brazil,brasil,canada,chile,china,costa rica,cuba,dinamarca,denmark,dominican republic,republica dominicana," +
  "ecuador,egypt,egipto,el salvador,england,inglaterra,scotland,escocia,wales,gales,ireland,irlanda,united kingdom,reino unido,uk,united states,united states of america," +
  "estados unidos,usa,us,france,francia,germany,alemania,greece,grecia,guatemala,haiti,honduras,hong kong,india,indonesia,israel,italy,italia,japan,japon,kenya," +
  "malaysia,mexico,netherlands,paises bajos,new zealand,nueva zelanda,nicaragua,nigeria,norway,noruega,pakistan,panama,paraguay,peru,philippines,filipinas,poland," +
  "polonia,portugal,puerto rico,romania,rumania,russia,rusia,saudi arabia,singapore,singapur,south africa,sudafrica,south korea,corea del sur,spain,espana,sweden," +
  "suecia,switzerland,suiza,turkey,turquia,ukraine,ucrania,united arab emirates,emiratos arabes unidos,uae,uruguay,venezuela,vietnam",
);
export const DEPARTMENTS = set(
  "amazonas,antioquia,arauca,atlantico,bolivar,boyaca,caldas,caqueta,casanare,cauca,cesar,choco,cordoba,cundinamarca,guainia,guaviare,huila,la guajira,guajira," +
  "magdalena,meta,narino,norte de santander,putumayo,quindio,risaralda,san andres y providencia,santander,sucre,tolima,valle del cauca,valle,vaupes,vichada,bogota d.c.",
);
export const US_STATES = set(
  "alabama,alaska,arizona,arkansas,california,colorado,connecticut,delaware,florida,georgia,hawaii,idaho,illinois,indiana,iowa,kansas,kentucky,louisiana,maine," +
  "maryland,massachusetts,michigan,minnesota,mississippi,missouri,montana,nebraska,nevada,new hampshire,new jersey,new mexico,new york,nueva york,north carolina," +
  "north dakota,ohio,oklahoma,oregon,pennsylvania,rhode island,south carolina,south dakota,tennessee,texas,utah,vermont,virginia,washington,west virginia,wisconsin,wyoming",
);
// The main Colombian cities besides Bogotá; lower case, no accents, for a regex.
export const CITIES = "medellin|cali|barranquilla|cartagena|bucaramanga|cucuta|pereira|manizales|ibague|santa marta|villavicencio|neiva|pasto|monteria|armenia|popayan|tunja|valledupar|sincelejo";
// US postal codes, upper case only. Those that a Colombian CV line can also carry are left out, since in doubt the visitor gets
// cards: AL AR CO CT DC DE GA HI IA ID IN LA MA MD ME MI MO MS MT NC NE ND OK OR PA SC SD UT VA.
export const US_STATE_CODES = set("AK,AZ,CA,FL,IL,KS,KY,MN,NH,NJ,NM,NV,NY,OH,RI,TN,TX,VT,WA,WI,WV,WY");

// Words that say how senior a person is, not what they do.
export const SENIORITY = ["senior", "junior", "semisenior", "semi", "sr", "jr", "lead", "ssr"];

// English and Spanish job words, taken from the most frequent title words of the store; applied to role terms both ways.
export const ROLE_PAIRS: [string, string][] = [
  ["assistant", "auxiliar"], ["assistant", "asistente"], ["advisor", "asesor"], ["technician", "técnico"], ["analyst", "analista"],
  ["operator", "operario"], ["executive", "ejecutivo"], ["apprentice", "aprendiz"], ["intern", "practicante"], ["coordinator", "coordinador"],
  ["driver", "conductor"], ["salesperson", "vendedor"], ["seller", "vendedor"], ["sales", "ventas"], ["sales", "comercial"],
  ["manager", "jefe"], ["manager", "gerente"], ["manager", "administrador"], ["engineer", "ingeniero"], ["cashier", "cajero"],
  ["leader", "líder"], ["mechanic", "mecánico"], ["doctor", "médico"], ["physician", "médico"], ["merchandiser", "mercaderista"],
  ["consultant", "consultor"], ["auditor", "auditor"], ["nurse", "enfermero"], ["waiter", "mesero"], ["waitress", "mesero"],
  ["cook", "cocinero"], ["cook", "cocina"], ["chef", "cocinero"], ["developer", "desarrollador"], ["receptionist", "recepcionista"], ["accountant", "contador"],
  ["lawyer", "abogado"], ["attorney", "abogado"], ["teacher", "docente"], ["teacher", "profesor"], ["psychologist", "psicólogo"],
  ["architect", "arquitecto"], ["designer", "diseñador"], ["electrician", "electricista"], ["warehouse", "bodega"], ["warehouse", "almacén"],
  ["security", "seguridad"], ["kitchen", "cocina"], ["cleaner", "aseo"], ["butcher", "carnicero"], ["welder", "soldador"],
  ["administrative", "administrativo"], ["marketing", "mercadeo"], ["data", "datos"], ["customer", "cliente"], ["purchasing", "compras"],
  ["accounting", "contable"], ["logistics", "logística"], ["maintenance", "mantenimiento"], ["representative", "representante"],
  ["planner", "planeador"], ["treasury", "tesorería"], ["finance", "finanzas"],
];
