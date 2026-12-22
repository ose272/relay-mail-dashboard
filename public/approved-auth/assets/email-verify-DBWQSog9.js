var c=Object.defineProperty;var p=(a,s,n)=>s in a?c(a,s,{enumerable:!0,configurable:!0,writable:!0,value:n}):a[s]=n;var l=(a,s,n)=>p(a,typeof s!="symbol"?s+"":s,n);(()=>{if(typeof window>"u"||customElements.get("email-verify"))return;const a="--bg:#000;--card:#1d1d1f;--ink:#f5f5f7;--sub:#a1a1a6;--line:#424245;--link:#2997ff;--err:#ff453a;--ok:#30d158",n=`<style>${`
  :host{--bg:#f5f5f7;--card:#fff;--ink:#1d1d1f;--sub:#6e6e73;--line:#d2d2d7;--link:#0066cc;--blue:#0071e3;--err:#d70015;--ok:#248a3d;
    display:block;background:var(--bg);color:var(--ink);padding:64px 16px;text-align:center;
    font:17px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;
    letter-spacing:-.022em;-webkit-font-smoothing:antialiased}
  @media(prefers-color-scheme:dark){:host(:not([theme=light])){${a}}}
  :host([theme=dark]){${a}}
  *{box-sizing:border-box}[hidden]{display:none!important}
  .card{max-width:520px;margin:auto;background:var(--card);border-radius:28px;padding:56px 32px 44px;animation:rise .8s cubic-bezier(.28,.11,.32,1) both}
  h2{font:600 clamp(28px,6vw,40px)/1.1 -apple-system,BlinkMacSystemFont,"SF Pro Display","Helvetica Neue",Arial,sans-serif;letter-spacing:-.005em;margin:0 0 14px}
  p{margin:0;color:var(--sub)}b{color:var(--ink);font-weight:600;overflow-wrap:anywhere}
  .otp{position:relative;display:flex;justify-content:center;gap:clamp(5px,1.8vw,10px);margin:36px 0 0}
  input{position:absolute;inset:0;width:100%;opacity:0;font-size:16px;border:0;cursor:text;z-index:1}
  .box{flex:0 1 52px;height:64px;display:grid;place-items:center;border:1px solid var(--line);border-radius:12px;font-size:30px;font-weight:600;transition:border-color .2s,box-shadow .2s,transform .2s}
  .box:nth-child(4){margin-left:clamp(4px,2vw,12px)}
  .box span{animation:pop .3s cubic-bezier(.34,1.56,.64,1)}
  input:focus~.box.on{border-color:var(--blue);box-shadow:0 0 0 4px rgba(0,113,227,.25);transform:translateY(-2px)}
  input:focus~.box.on:empty::after{content:"";width:2px;height:30px;background:var(--blue);animation:blink 1.1s steps(1) infinite}
  .busy .box{animation:pulse 1s ease-in-out infinite}
  .busy .box:nth-child(2){animation-delay:.08s}.busy .box:nth-child(3){animation-delay:.16s}.busy .box:nth-child(4){animation-delay:.24s}.busy .box:nth-child(5){animation-delay:.32s}.busy .box:nth-child(6){animation-delay:.4s}
  .bad{animation:shake .5s}.bad .box{border-color:var(--err);color:var(--err)}
  .msg{min-height:25px;margin:16px 0;font-size:14px;color:var(--sub)}.msg.err{color:var(--err)}
  button{font:inherit;letter-spacing:inherit;cursor:pointer;border:0;background:none;color:var(--link);padding:8px 12px;border-radius:980px}
  button:hover:enabled{text-decoration:underline}button:disabled{color:var(--sub);cursor:default}
  button:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
  .primary{background:var(--blue);color:#fff;padding:11px 28px;margin-top:28px;transition:background .2s,transform .15s}
  .primary:hover:enabled{background:#0077ed;text-decoration:none}.primary:active{transform:scale(.96)}
  svg{width:88px;height:88px;margin:0 auto 24px;display:block;fill:none;stroke:var(--ok);stroke-width:3;stroke-linecap:round;stroke-linejoin:round;animation:pop .6s cubic-bezier(.34,1.56,.64,1)}
  circle{stroke-dasharray:252;stroke-dashoffset:252;animation:draw .7s .1s ease forwards}
  path{stroke-dasharray:70;stroke-dashoffset:70;animation:draw .4s .65s ease forwards}
  .done{animation:rise .6s cubic-bezier(.28,.11,.32,1) both}
  @keyframes rise{from{opacity:0;transform:translateY(24px)}}
  @keyframes pop{from{opacity:0;transform:scale(.5)}}
  @keyframes draw{to{stroke-dashoffset:0}}
  @keyframes blink{50%{opacity:0}}
  @keyframes pulse{50%{opacity:.4;transform:translateY(-4px)}}
  @keyframes shake{20%,60%{transform:translateX(-10px)}40%,80%{transform:translateX(10px)}}
  @media(prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important}}`}</style>
  <section class="card" aria-live="polite">
    <div class="form">
      <h2>Check your email.</h2>
      <p>Enter the 6-digit code we sent to<br><b class="email"></b></p>
      <div class="otp">
        <input type="text" inputmode="numeric" autocomplete="one-time-code" aria-label="6-digit verification code">
        ${'<div class="box" aria-hidden="true"></div>'.repeat(6)}
      </div>
      <p class="msg" role="status"></p>
      <button type="button" class="again"></button>
    </div>
    <div class="done" hidden>
      <svg viewBox="0 0 88 88" aria-hidden="true"><circle cx="44" cy="44" r="40"/><path d="M27 45l12 12 23-25"/></svg>
      <h2 tabindex="-1">Email verified.</h2>
      <p>You’re all set.</p>
      <button type="button" class="primary">Continue</button>
    </div>
  </section>`;class o extends HTMLElement{constructor(){super();const t=this.attachShadow({mode:"open"});t.innerHTML=n,this.$=e=>t.querySelector(e),this.boxes=[...t.querySelectorAll(".box")],this.input=this.$("input"),this.input.addEventListener("input",()=>this.onInput()),["focus","click","keyup","select"].forEach(e=>this.input.addEventListener(e,()=>{const i=this.input.value.length;this.input.setSelectionRange(i,i),this.paint()})),this.$(".again").addEventListener("click",()=>this.sendAgain()),this.$(".primary").addEventListener("click",()=>this.emit("continue"))}connectedCallback(){this.paint(),this.cooldown()}disconnectedCallback(){clearInterval(this.timer)}attributeChangedCallback(){this.$(".email").textContent=this.getAttribute("email")||"your email"}emit(t){this.dispatchEvent(new CustomEvent("email-verify:"+t,{bubbles:!0,composed:!0}))}say(t,e){const i=this.$(".msg");i.textContent=t,i.classList.toggle("err",!!e)}paint(){const t=this.input.value;this.boxes.forEach((e,i)=>{const r=t[i]||"";e.textContent!==r&&(e.innerHTML=r?`<span>${r}</span>`:""),e.classList.toggle("on",i===Math.min(t.length,5))})}onInput(){this.busy||(this.input.value=this.input.value.replace(/\D/g,"").slice(0,6),this.$(".otp").classList.remove("bad"),this.say(""),this.paint(),this.input.value.length===6&&this.submit(this.input.value))}async submit(t){const e=this.$(".otp");this.busy=this.input.readOnly=!0,e.classList.add("busy"),this.say("Verifying…");let i=!1,r="That code isn’t right. Check your email and try again.";try{if(!this.verify)throw new Error("email-verify: set el.verify");i=await this.verify(t)===!0}catch(d){console.error(d),r="We couldn’t check your code. Please try again."}this.busy=this.input.readOnly=!1,e.classList.remove("busy"),i?(clearInterval(this.timer),this.$(".form").hidden=!0,this.$(".done").hidden=!1,this.$(".done h2").focus(),this.emit("verified")):(this.input.value="",this.say(r,!0),e.classList.add("bad"),this.busy=!0,setTimeout(()=>{this.busy=!1,e.classList.remove("bad"),this.paint(),this.input.focus()},800),this.emit("failed"))}cooldown(t=30){const e=this.$(".again");clearInterval(this.timer);const i=()=>{e.disabled=t>0,e.textContent=t>0?`Resend code in ${t}s`:"Resend code",t--<=0&&clearInterval(this.timer)};i(),this.timer=setInterval(i,1e3)}async sendAgain(){this.$(".again").disabled=!0;try{if(!this.resend)throw new Error("email-verify: set el.resend");await this.resend(),this.say("A new code is on its way."),this.cooldown()}catch(t){console.error(t),this.say("We couldn’t send a new code. Please try again.",!0),this.$(".again").disabled=!1}}reset(){this.input.value="",this.$(".form").hidden=!1,this.$(".done").hidden=!0,this.say(""),this.paint(),this.cooldown()}}l(o,"observedAttributes",["email"]),customElements.define("email-verify",o)})();
