const header=document.querySelector('header');
document.querySelector('.menu').onclick=()=>header.classList.toggle('open');
document.querySelectorAll('nav a').forEach(a=>a.onclick=()=>header.classList.remove('open'));
document.querySelector('#offer').onsubmit=e=>{e.preventDefault();e.currentTarget.querySelector('.success').hidden=false};
