// Keep unverified Gmail permissions limited to explicitly configured demo identities.
export function googleReviewEmailAllowed(env,email){
 const configured=env.GOOGLE_MODIFY_REVIEW_EMAILS||env.GOOGLE_MODIFY_REVIEW_EMAIL;
 if(!configured)return true;
 return typeof email==='string'&&configured.split(',').map(value=>value.trim().toLowerCase()).filter(Boolean).includes(email.trim().toLowerCase());
}

export async function googleReviewWorkspaceAllowed(env,db,workspaceId){
 if(!env.GOOGLE_MODIFY_REVIEW_EMAILS&&!env.GOOGLE_MODIFY_REVIEW_EMAIL)return true;
 const owner=await db.prepare('SELECT u.email FROM auth_workspaces w JOIN auth_users u ON u.id=w.owner_user_id WHERE w.id=?').bind(workspaceId).first();
 return !!owner&&googleReviewEmailAllowed(env,owner.email);
}
