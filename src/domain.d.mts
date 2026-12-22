export type ParsedLead = {email:string;name:string;store:string};
export function parseLeads(text:string,existing?:Array<{email?:string}>):{
  leads:ParsedLead[];
  duplicates:number;
  invalid:number;
};
