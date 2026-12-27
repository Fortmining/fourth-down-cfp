'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useEffect,useRef,useState,type MouseEvent} from 'react';
import {House,Radio,Shield,ArrowRightLeft,Menu,Bell,Star,Trophy,ChartNoAxesColumn,Medal,
  UsersRound,Newspaper,Settings,Info,ChevronRight,X,ClipboardList,GraduationCap,ChartBar,History} from 'lucide-react';
import AccessibleDialog from './AccessibleDialog';
import './navigation-sheet.css';

const primary=[
  {label:'Home',href:'/',Icon:House},{label:'Games',href:'/games',Icon:Radio},
  {label:'Teams',href:'/teams',Icon:Shield},{label:'Portal',href:'/transfers',Icon:ArrowRightLeft},
  {label:'More',href:'/more',Icon:Menu}
];
const desktop=[...primary.slice(0,4),{label:'Recruiting',href:'/recruiting',Icon:GraduationCap},
  {label:'Playoffs',href:'/playoffs',Icon:Trophy},{label:'Rankings',href:'/rankings',Icon:Medal},primary[4]];
const groups=[
  ['My Fourth Down',[
    ['/following','Following',Star],['/settings#alerts','Notifications',Bell],
    ['/settings#notification-history','Alert history',History],['/settings','Settings',Settings]
  ]],
  ['Around the league',[
    ['/pulse','Pulse news',Newspaper],['/playoffs','Playoffs',Trophy],
    ['/rankings','Rankings',Medal],['/stats','National stats',ChartNoAxesColumn],
    ['/heisman','Heisman race',ChartBar],['/resumes','Team resumes',ClipboardList]
  ]],
  ['Teams & players',[
    ['/recruiting','Recruiting',GraduationCap],['/transfers','Transfer portal',ArrowRightLeft],
    ['/teams','All teams',Shield],['/players','Players',UsersRound]
  ]]
] as const;

export function Destinations({onChoose}:{onChoose?:(event:MouseEvent<HTMLAnchorElement>,href:string)=>void}){
  return <nav className="fdDirectory" aria-label="More destinations">
    {groups.map(([title,items])=><section key={title}>
      <h3>{title}</h3>
      <div>{items.map(([href,label,Icon])=><a key={href} href={href} onClick={e=>onChoose?.(e,href)}>
        <Icon size={18} aria-hidden="true"/><b>{label}</b><ChevronRight size={14} aria-hidden="true"/>
      </a>)}</div>
    </section>)}
    <a className="fdAbout" href="/about" onClick={e=>onChoose?.(e,'/about')}><Info size={16}/> How Fourth Down works</a>
  </nav>;
}

export function Masthead(){
  return <div className="siteHeader fdHeader">
    <Link prefetch={false} className="brand" href="/" aria-label="Fourth Down home">
      <span className="fdEmblem" aria-hidden="true">4<sup>TH</sup></span>FOURTH DOWN
    </Link>
    <TrackerNavigation/>
    <div className="fdUtilities">
      <Link prefetch={false} href="/following" aria-label="Following"><Star size={20}/></Link>
      <Link prefetch={false} href="/settings#alerts" aria-label="Notifications"><Bell size={20}/></Link>
    </div>
  </div>;
}
export function FootballLinks(){
  const path=usePathname();
  return <nav className="mobileQuickLinks" aria-label="Player and team coverage">
    {['/recruiting','/transfers','/players','/stats'].map((href,i)=><Link key={href} href={href} prefetch={false} aria-current={path===href?'page':undefined}>{['Recruiting','Transfer Portal','Players','Stats'][i]}</Link>)}
  </nav>;
}
export default function TrackerNavigation({mobile=false}:{mobile?:boolean;detail?:boolean;contentReady?:boolean}){
  const path=usePathname(),router=useRouter();
  const [open,setOpen]=useState(false);
  const opened=useRef(false),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const back=()=>{if(opened.current){opened.current=false;setOpen(false);}};
    window.addEventListener('popstate',back);
    return()=>window.removeEventListener('popstate',back);
  },[]);
  useEffect(()=>{
    if(!open)return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return()=>{document.body.style.overflow=previous;};
  },[open]);
  function show(){
    trigger.current?.focus();
    history.pushState({...history.state,fdMoreSheet:true},'',location.href);
    opened.current=true;setOpen(true);
  }
  function dismiss(href?:string){
    if(href){
      const replace=history.state?.fdMoreSheet;
      opened.current=false;setOpen(false);
      if(replace){
        const state={...history.state};delete state.fdMoreSheet;
        history.replaceState(state,'',location.href);router.replace(href);
      }else router.push(href);
    }else if(history.state?.fdMoreSheet)history.back();
    else{opened.current=false;setOpen(false);}
  }
  const current=path.startsWith('/game/')?'/games':path.startsWith('/team/')?'/teams':
    mobile&&path==='/recruiting'?'/transfers':['/scenarios','/resumes'].includes(path)?'/playoffs':path;
  const items=mobile?primary:desktop;
  const tab=items.some(item=>item.href===current)?current:'/more';
  return <>
    <nav className={mobile?'mobileTrackerNav':'desktopTrackerNav'} aria-label={mobile?'Mobile tracker navigation':'Tracker sections'}>
      {items.map(({label,href,Icon})=>mobile&&href==='/more'?
        <button ref={trigger} key={href} className={'moreNavTrigger'+(tab===href?' active':'')} aria-expanded={open} aria-haspopup="dialog" aria-controls={open?'more-navigation-sheet':undefined} onClick={show}>
          <Icon size={21}/><span>{label}</span>
        </button>:
        <Link prefetch={false} href={href} key={href} aria-current={tab===href?'page':undefined}>
          {mobile&&<Icon size={21}/>}<span>{label}</span>
        </Link>)}
    </nav>
    {open&&<AccessibleDialog id="more-navigation-sheet" className="moreNavSheet fdSheet" label="More navigation" onClose={()=>dismiss()}>
      <div className="moreSheetHeading"><h2>Explore</h2><button aria-label="Close navigation" onClick={()=>dismiss()}><X size={21}/></button></div>
      <Destinations onChoose={(e,href)=>{
        if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
        e.preventDefault();dismiss(href);
      }}/>
    </AccessibleDialog>}
  </>;
}
