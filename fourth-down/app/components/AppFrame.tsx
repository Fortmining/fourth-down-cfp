"use client";
import Link from 'next/link';
import {useEffect,useState,type ReactNode} from 'react';
import NewsReviewNotice from './NewsReviewNotice';
import {refreshExistingNotificationWorker} from '../lib/notification-client';
import TrackerNavigation from './TrackerNavigation';import {readAppearance} from '../lib/appearance';import './fan-experience.css';
export default function AppFrame({title,eyebrow='FOURTH DOWN',description,children,compact=false}:{compact?:boolean;title:string;eyebrow?:string;description?:string;children:ReactNode}){
 useEffect(()=>{void refreshExistingNotificationWorker();const resume=()=>{if(document.visibilityState==='visible')void refreshExistingNotificationWorker();};document.addEventListener('visibilitychange',resume);return()=>document.removeEventListener('visibilitychange',resume);},[]);
 const [appearance,setAppearance]=useState('dark'),[theme,setTheme]=useState('stadium');
 useEffect(()=>{const read=()=>{setAppearance(readAppearance());try{const t=localStorage.getItem('fourth-down-theme');setTheme(['stadium','turf','prime','blue'].includes(t||'')?t!:'stadium');}catch{}};read();window.addEventListener('storage',read);window.addEventListener('fourth-down-display-changed',read);return()=>{window.removeEventListener('storage',read);window.removeEventListener('fourth-down-display-changed',read);};},[]);
 return <div className={"shell fanApp"+(compact?" compactHome":"")} data-appearance={appearance} data-theme={theme}><Link prefetch={false} className="skip" href="#main-content">Skip to content</Link><div className="siteHeader"><Link prefetch={false} className="brand" href="/"><span className="mark">4<span>TH</span></span> FOURTH DOWN</Link><TrackerNavigation/><div className="mobileQuickLinks"><Link prefetch={false} href="/recruiting">Recruiting</Link><Link prefetch={false} href="/transfers">Portal</Link></div></div><main id="main-content"><NewsReviewNotice/><div className="pageHeading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description&&<p>{description}</p>}</div>{children}</main><footer className="fanFooter"><Link prefetch={false} className="brand" href="/">FOURTH DOWN</Link><p>College football. Coast to coast.</p><div><Link prefetch={false} href="/about">How Fourth Down works</Link><Link prefetch={false} href="/settings">Settings</Link></div></footer><TrackerNavigation mobile/></div>;
}
