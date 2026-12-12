/**
* 	Generic JSON rest JSL3 - extension
*	 	
*	version	: 1.1 
*	author	: dr. G.Metaxas
* 	Copyright 2020 Ambianti B.V.
* 	
*	Permission is hereby granted, free of charge, to any person obtaining a copy of this software and 
*	associated documentation files (the "Software"), to deal in the Software without restriction, 
*	including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, 
*	and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, 
*	subject to the following conditions:
*	
*	The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
*	
*	THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, 
*	INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. 
*	IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, 
*	WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE 
*	SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*	
*/
import fetch from 'node-fetch';
import { createRequire } from "module";
const require = createRequire(import.meta.url);

const restApiInit=require("./rest.js");
const jpath=require('@codemax/jpath');
const express=require('express');
const fs  = require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');

const FG_RESET 	='\x1b[0m';			
const FG_BLACK 	='\x1b[30m';	//BG 40,  bright fg 90  bright(gray) bg 100
const FG_RED	='\x1b[31m';
const FG_GREEN 	='\x1b[32m';
const FG_YELLOW	='\x1b[33m'	, FG_YELLOW_BRIGHT	='\x1b[93m';
const FG_BLUE  	='\x1b[34m'	, FG_BLUE_BRIGHT	='\x1b[94m';

async function runTests(storageType,runSeq){
	console.log(FG_GREEN,'='.repeat(75),FG_RESET);
	console.log(FG_GREEN,'='.repeat(75),FG_RESET);
	console.log(FG_GREEN,'='.repeat(75),FG_RESET);
	let testCase=0;
	/**
		variants:
			asyncAssertTrue(title,cb,fn)
			asyncAssertTrue(title,fn)
			asyncAssertTrue(fn)
			asyncAssertTrue(cb,fn)
	**/
	async function asyncAssertTrue(title,cb,fn){
		if(!fn){
			fn=cb;
			cb=undefined;
			if(!fn){
				fn=title;
				title=undefined;
			}
		};
		if(!cb && (typeof title=='function')){
			cb=title;
			title=undefined;
		};
		console.log('');
		title=`T${runSeq}.${++testCase}:: ${title??''} - [${storageType} @ ${local_server_addr}]`;
		if(title){
			console.log(FG_YELLOW,title,FG_RESET);		
		};
		const expOutcome=cb && await reloadStorage().then(expOutcome=>{
			cb(expOutcome);
			return expOutcome;
		});
		const ret=(await fn(expOutcome)) && !(expOutcome && jpath.valueTest(expOutcome)(await reloadStorage()));	
		if(!ret){
			console.log(FG_RED,'assertTrue',FG_RESET,fn.toString(), '\n',FG_RED,'failed',FG_RED,ret,FG_RESET);
			throw new Error("FAILED");
			process.exit(-1);
		}else{
			console.log(FG_GREEN,'assertTrue',FG_RESET,fn.toString(), '\n',FG_GREEN,'passed',FG_YELLOW_BRIGHT, ret, FG_RESET);
		}
	}
	/**
		variants:
			asyncAssertFalse(title,cb,fn)
			asyncAssertFalse(title,fn)
			asyncAssertFalse(fn)
			asyncAssertFalse(cb,fn)
	**/
	async function asyncAssertFalse(title,cb,fn){
		if(!fn){
			fn=cb;
			cb=undefined;
			if(!fn){
				fn=title;
				title=undefined;
			}
		};
		if(!cb && (typeof title=='function')){
			cb=title;
			title=undefined;
		};
		console.log('');
		title=`T${runSeq}.${++testCase}:: ${title??''} - [${storageType} @ ${local_server_addr}]`;
		if(title){
			console.log(FG_YELLOW,title,FG_RESET);		
		};
		const expOutcome=cb && await reloadStorage().then(expOutcome=>{
			expOutcome[jpath.sealed]=true;
			cb(expOutcome);
			return expOutcome;
		});
		const err=(await fn(expOutcome)) || (expOutcome && jpath.valueTest(expOutcome)(await reloadStorage()));	
		if(err){
			console.log(FG_RED,'assertFalse',FG_RESET,fn.toString(), '\n',FG_RED,'failed',FG_RED,err,FG_RESET);
			throw new Error("FAILED");
			process.exit(-1);
		}else{
			console.log(FG_GREEN,'assertFalse',FG_RESET,fn.toString(), '\n',FG_GREEN,'passed',FG_YELLOW_BRIGHT,err,FG_RESET);
		}
	}

	const resStatus		=(res)=>`${res.status??''} ${res.statusText??''}|${res.message??''}`;
	const resStatusIf	=(res,wrongStatus)=>res.status==wrongStatus?resStatus(res):undefined;//console.log('as expected',resStatus(res));
	const resStatusIfNot=(res,rightStatus)=>res.status!=rightStatus?resStatus(res):undefined;//console.log('as expected',resStatus(res));
	
	const app=express();
	app.use(express.text({limit: '50kb', type:'text/*'})); // for parsing text/plain 
	app.use(express.json({limit: '4mb',strict:false})); // for parsing application/json 
	app.use(express.urlencoded({limit: '4mb',extended:true}));

	
	async function fetchWithRecoveryFrom412(method,options,attempts=10){
		const res=await fetch(method,options);
		if((res.status==412)&&((--attempts)>0)){
			await new Promise((resolve)=>setTimeout(resolve,20));
			console.log('412 - retry attempts remaining',attempts);
			return await fetchWithRecoveryFrom412(method,options,attempts);
		}else{
			return res;
		};
	}
	
	const colors_json={
		"red":{
			"id" :"red",
			"hex":"#ff0000",
			"rgb":[255,0,0],
			"hsl":[0,100,50],
			"extra":{
				"flag":1
			}
		},
		"green":{
			"id" :"green",
			"hex":"#00ff00",
			"rgb":[0,255,0],
			"hsl":[120,100,50],
			"extra":{
				"flag":2
			}
		},
		"blue":{
			"id" :"blue",
			"hex":"#0000ff",
			"rgb":[0,0,255],
			"hsl":[240,100,50],
			"extra":{
				"flag":3
			}
		}
	};
	const colors_json_str=JSON.stringify(colors_json);
	

	
	const {reloadStorage,resetStorage}=(()=>{
		const storage=require(storageType)('./.colors.json');
		const reloadStorage=()=>storage.loadData().then(x=>x && JSON.parse(x));
		const resetStorage=(json=colors_json_str)=>storage.saveData(json,false);	
		return {reloadStorage,resetStorage};
	})();
	
	
	const colorAPI=await restApiInit(require(storageType)('./.colors.json'),jpath.all(
		(v)=>{//auto assign id when v['undefined'] has no id
			const undefined_color=v['undefined']?.id??v['undefined'];
			if(undefined_color){
				v[undefined_color.id=undefined_color.hex]=undefined_color;
				delete v['undefined'];
			}
		},	
		{//data format
			'*':{
				id	:jpath.ID(),
				hex	:/^\#[0-9a-f]{6}$/,
				rgb :[jpath.limit(Number,0,255),jpath.limit(Number,0,255),jpath.limit(Number,0,255)],
				hsl :[jpath.limit(Number,0,360),jpath.limit(Number,0,100),jpath.limit(Number,0,100)]			
			}
		}
	),'',structuredClone(colors_json));
	
	app.use('/colors',colorAPI);

	const array_json=[{name:"alpha"},{name:"beta"},{name:"gamma"}];
	const arrayStorage=require(storageType)('./.array.json');
	await arrayStorage.saveData(JSON.stringify(array_json));
	
	const arrayAPI=await restApiInit(
		require(storageType)('./.array.json'),//make sure it is clear that the api owns it, that's why we pass it as a parameter directly
		[,,
			jpath.either(undefined,null,{
				id	:jpath.ID(),
				name:String
			})
		]
	);
	app.use('/list',arrayAPI);

	const server=app.listen(0);
	const local_server_addr=`http://localhost:${server.address().port}`;
	try{
		

		console.log('Testing API');

		
		if(1){

			await resetStorage("{}");//empty the storage
			await asyncAssertFalse('Testing GET after external change',()=>{},async function(){	
				const res=await fetch( `${local_server_addr}/colors` ,{
					method	:'GET',
				});
				return resStatusIfNot(res,200);
			});
			
			await resetStorage();
			await asyncAssertFalse('Testing get',()=>{},async function(){	
				const res=await fetch( `${local_server_addr}/colors` );		
				return jpath.valueTest(colors_json)(await res.json()) 		 || //verify response has the data
						resStatusIfNot(res,200);
			});
			
			await asyncAssertFalse('Testing get with dataset root path',async function(){	
				colorAPI.datasetRootPath='red/rgb';
				colorAPI.authorizationCheck=(req,res,next)=>{
					const {path,query}=req[colorAPI.sRestPathAndFilter];
					console.log(path);
					next();
				};
				const res1=await fetch( `${local_server_addr}/colors/red/rgb` );
				const res2=await fetch( `${local_server_addr}/colors/0` );
				const res3=await fetch( `${local_server_addr}/colors/` );
				colorAPI.authorizationCheck=undefined;
				colorAPI.datasetRootPath='';
				console.log(res1.status,res2.status,res3.status);//,await res2.text(),await res3.text());
				return  resStatusIfNot(res1,404) ||
						resStatusIfNot(res2,200) ||
						resStatusIfNot(res3,200) ||
						jpath.valueTest(colors_json.red.rgb[0])(await res2.text())||
						jpath.valueTest(colors_json.red.rgb)(await res3.json());				
			});
			

			await asyncAssertFalse('Testing GET with path',async function(){	
				const res=await fetch( `${local_server_addr}/colors/red` );
				return jpath.valueTest(colors_json)(await reloadStorage()) || 
						jpath.valueTest(colors_json.red)(await res.json()) || 
						resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing GET with filters',async function(){	
				const res=await fetch( `${local_server_addr}/colors?id=red&id=blue` );
				//console.log(response);
				return jpath.valueTest([colors_json.red,colors_json.blue])(await res.json()) || resStatusIfNot(res,200);
			});


			await asyncAssertFalse('Testing GET with filter',async function(){	
				const res=await fetch( `${local_server_addr}/colors?rgb=${encodeURIComponent('255,0,0')}` );
				return jpath.valueTest(colors_json)(await reloadStorage()) || 
						jpath.valueTest([colors_json.red])(await res.json()) || 
						resStatusIfNot(res,200);
			});
						
			app.set('query parser', 'extended');						
			await asyncAssertFalse('Testing GET with extended express query parser filters a',()=>{},async function(expOutcome){	
				const res=await fetch( `${local_server_addr}/colors?extra[flag]=2&extra[flag]=3` ,{
					method	:'GET',
				});
				return jpath.valueTest([expOutcome.green,expOutcome.blue])(await res.json()) || resStatusIfNot(res,200);
			});			
	
			await asyncAssertFalse('Testing GET with extended express query parser filters b',()=>{},async function(expOutcome){	
				const res=await fetch( `${local_server_addr}/colors?rgb[length]&rgb[0]=255&extra[flag]` ,{
					method	:'GET',
				});
				return jpath.valueTest([expOutcome.red])(await res.json()) || resStatusIfNot(res,200);
			});
			
			await asyncAssertFalse('Testing GET with extended express query parser filters c',()=>{},async function(expOutcome){	
				const res=await fetch( `${local_server_addr}/colors?extra[flag]` ,{
					method	:'GET',
				});
				return jpath.valueTest(Object.values(expOutcome))(await res.json()) || resStatusIfNot(res,200);
			});
			
			//
			await asyncAssertFalse('Testing PUT',
				expOutcome=>{
					expOutcome.red.description='nice color';
				},
				async function(){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red/description` ,{
						method	:'PUT',
						headers	:{'Content-Type': 'text/plain','Accept': 'application/json'},
						body	:'nice color'	
					});
					return jpath.valueTest('nice color')(await res.json()) || resStatusIfNot(res,201);
				}
			);	

			//
			await asyncAssertFalse('Testing PUT with Prefer header, return=minimal',async function(){	
				const response=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red/description` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'text/plain','Prefer': 'return=minimal,foo,bar'},
					body	:'very nice color'	
				});
				return jpath.valueTest({
					status:204,
					location:'/colors/red/description',
				})({
					status:response.status,
					location:response.headers.get('location'),
				});
			});	


			//
			await asyncAssertTrue('Testing PUT / can replace dataset',async function(){	
				const oldData=JSON.stringify(colors_json);
				const newData=JSON.stringify({
					"x":{
						"id" :"x",
						"hex":"#ff0000",
						"rgb":[255,0,0],
						"hsl":[0,100,50]
					}
				});
				const r1=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:newData
				});
				const r2=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:oldData
				});
				const r3=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'GET',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
				});
				return !resStatusIfNot(r1,200) && !resStatusIfNot(r2,200) && !resStatusIfNot(r3,200)
					&& (await r1.text()==newData) && (await r2.text()==oldData) && (await r3.text()==oldData);
			});	


			//
			const yellow={id:'yellow',hex:'#ffff00',rgb:[255,255,0],hsl:[60,100,50]};
			await asyncAssertFalse('Testing POST',expOutcome=>{
					expOutcome.yellow=yellow;
				},
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
						method	:'POST',
						headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
						body	:JSON.stringify(yellow)
					});
					return jpath.valueTest(expOutcome.yellow)(await res.json()) || resStatusIfNot(res,201);
				}
			);

			//
			const gray={id:'#101010',hex:'#101010',rgb:[16,16,16],hsl:[60,100,50]};
			await asyncAssertFalse('Testing POST',expOutcome=>{
					expOutcome['#101010']=gray;
					delete gray.id;//auto ID should recreate it and the REST should return the location after the validator choice of id 
				},
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
						method	:'POST',
						headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
						body	:JSON.stringify(gray)
					});
					return jpath.valueTest(expOutcome['#101010'])(await res.json()) || resStatusIfNot(res,201)
						|| (res.headers.get('location')!=`/colors/${encodeURIComponent('#101010')}`);
				}
			);

			//
			await asyncAssertFalse('Testing DELETE',expOutcome=>{
					expOutcome.yellow=undefined;
				},
				async function(){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/yellow` ,{method:'DELETE'});
					return resStatusIfNot(res,204);
				}
			);
			
			await asyncAssertFalse('Testing array get',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/list/`);
				return jpath.valueTest(array_json)(await res.json()) || resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing array delete',async function(){	
				console.log(await fetchWithRecoveryFrom412( `${local_server_addr}/list`).then(res=>res.json()));
				
				const firstDelete =await fetchWithRecoveryFrom412(`${local_server_addr}/list/0`,{method:'DELETE'});
				//we should get [beta,gamma]
				
				const secondDelete=await fetchWithRecoveryFrom412(`${local_server_addr}/list/1`,{method:'DELETE'});
				//we should get [beta]
				
				const thirdDelete=await fetchWithRecoveryFrom412(`${local_server_addr}/list/2`,{method:'DELETE'});
				//we should get a 404 (the list doesn't have item[2] any more)
				
				const finalState=await fetchWithRecoveryFrom412( `${local_server_addr}/list/`);
				
				return resStatusIfNot(firstDelete,204) || resStatusIfNot(secondDelete,204) || resStatusIfNot(thirdDelete,404) ||
						jpath.valueTest([array_json[1]])(await finalState.json());
			});
			
			

			//
			await asyncAssertFalse('Testing PATCH',async function(){	
				const patch={
					description:'nice color',
					composition:'mostly red'
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});	
				const colors=await reloadStorage();
				return jpath.all(colors.red,patch)(await res.json()) || resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing PATCH with filter',async function(){	
				const patch={
					description:'very nice color',
					composition:'primary'
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors?id=red&id=green` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});
				
				const colors=await reloadStorage();
												
				return  jpath.all([colors.red,colors.green],[,,patch])(await res.json()) || resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing PATCH with multiple items',async function(){	
				const patch={
					'green':{rating:20},
					'red'  :{rating:10},
					'blue' :{rating:15}
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});
				
				const colors=await reloadStorage();
				return jpath.all(colors,patch)(await res.json()) || resStatusIfNot(res,200);
								 
			});

			await asyncAssertFalse('Testing PATCH with request Prefer header return=minimal',async function(){	
				const patch={
					'green':{rating:20},
					'red'  :{rating:10},
					'blue' :{rating:15}
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Prefer': 'return=minimal,foo,bar'},
					body	:JSON.stringify(patch)
				});
				const statusError=resStatusIfNot(res,204);
				if(statusError){
					return statusError;
				}
				const url=`${local_server_addr}${res.headers.get('location')}`;
				const representation=await fetchWithRecoveryFrom412(url);
				const colors=await reloadStorage();
				return jpath.all(colors,patch)(await representation.json()) || resStatusIfNot(representation,200);
								 
			});


			await asyncAssertFalse('Testing PATCH with multiple items(delete properties)',async function(){	
				const patch={
					'green':{rating:null},
					'red'  :{rating:null},
					'blue' :{rating:null}
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});
				
				const colors=await reloadStorage();
												
				return jpath.all(colors,{
					'*':{
						rating:undefined
					}
				})(await res.json()) || resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing PATCH with array items(as per rfc7386)',async function(){	
				const patch={
					'green':{ratings:[10,20,30]},
					'red'  :{ratings:[11,21,31]},
					'blue' :{ratings:[12,22,32]}
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});
				
				const colors=await reloadStorage();
				return jpath.all(colors,patch)(await res.json()) || resStatusIfNot(res,200);
								 
			});

			await asyncAssertFalse('Testing PATCH with array items(as per rfc7386)',async function(){	
				const patch={
					'green':{ratings:[110,120]},
					'red'  :{ratings:[111,121]},
					'blue' :{ratings:[112,122]}
				};
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
					body	:JSON.stringify(patch)
				});
				
				const colors=await reloadStorage();
												
				return jpath.all(colors,{
					'green':{ratings:jpath.limit([110,120],2)},
					'red'  :{ratings:jpath.limit([111,121],2)},
					'blue' :{ratings:jpath.limit([112,122],2)}
				})(await res.json()) || resStatusIfNot(res,200);
			});


			//
			await asyncAssertFalse('Testing MOVE with json',expOutcome=>{
					expOutcome.redish=expOutcome.red;
					expOutcome.redish.id='redish';
					delete expOutcome.red;
				},
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red` ,{
						method	:'MOVE',
						headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
						body	:JSON.stringify({id:'redish'})
					});					   
					return jpath.valueTest(expOutcome.redish)(await res.json()) ||  resStatusIfNot(res,200);
			});
			//
			await asyncAssertFalse('Testing MOVE with plaintext',expOutcome=>{
					expOutcome.red=expOutcome.redish;
					expOutcome.red.id='red';
					delete expOutcome.redish;
				},async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/redish` ,{
						method	:'MOVE',
						headers	:{'Content-Type': 'text/plain','Accept': 'application/json'},
						body	:'red'
					});
					return jpath.valueTest(expOutcome.red)(await res.json()) || resStatusIfNot(res,200);
			});

			//
			await asyncAssertFalse('Testing MOVE on existing destination',async function(expOutcome){	
				//should return 409 because red exists	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red` ,{
					method	:'MOVE',
					headers	:{'Content-Type': 'text/plain','Accept': 'application/json'},
					body	:'green'
				});
				return resStatusIfNot(res,409) ; 	
			});


			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'POST',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()-60000).toGMTString()},
					body	:JSON.stringify({
						"id" :"orange",
						"hex":"#ffa500",
						"rgb":[255,170,0],
						"hsl":[40,100,50]
					})
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==412;
			});
			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
					method	:'POST',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()+60000).toGMTString()},
					body	:JSON.stringify({
						"id" :"orange",
						"hex":"#ffa500",
						"rgb":[255,170,0],
						"hsl":[40,100,50]
					})
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==201;
			});

			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/orange` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()-60000).toGMTString()},
					body	:JSON.stringify({
						description:"nice orange"
					})
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==412;
			});
			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/orange` ,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()+60000).toGMTString()},
					body	:JSON.stringify({
						description:"nice orange"
					})
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==200;
			});

			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/orange/hex` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'text/plain','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()-60000).toGMTString()},
					body	:"#ffaa00"
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==412;
			});
			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/orange/hex` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'text/plain','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()+60000).toGMTString()},
					body	:"#ffaa00"
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==200;
			});

			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetch( `${local_server_addr}/colors/orange` ,{
					method	:'MOVE',
					headers	:{'Content-Type': 'text/plain','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()-60000).toGMTString()},
					body	:"oranje"
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==412;
			});
			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetch( `${local_server_addr}/colors/orange` ,{
					method	:'MOVE',
					headers	:{'Content-Type': 'text/plain','Accept': 'application/json','If-Unmodified-Since':new Date(Date.now()+60000).toGMTString()},
					body	:"oranje"
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==200;
			});

			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetch( `${local_server_addr}/colors/oranje` ,{
					method	:'DELETE',
					headers	:{'If-Unmodified-Since':new Date(Date.now()-60000).toGMTString()},
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==412;
			});
			await asyncAssertTrue('Testing if-unmodified-since',async function(){	
				const res=await fetch( `${local_server_addr}/colors/oranje` ,{
					method	:'DELETE',
					headers	:{'If-Unmodified-Since':new Date(Date.now()+60000).toGMTString()},
				});
				console.log(res.message||(res.status + ' ' + res.statusText));
				return res.status==204;
			});

			//
			await asyncAssertFalse('Testing PUT with Prefer header, return=minimal',async function(){	
				const description='super nice color';
				const tstColors=await reloadStorage()
				tstColors.red.description='super nice color';
				
				const response=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/red/description` ,{
					method	:'PUT',
					headers	:{'Content-Type': 'text/plain','Prefer': 'return=minimal,foo,bar'},
					body	:description		
				});
				const newColors=await reloadStorage()
				return jpath.valueTest(tstColors)(newColors) || jpath.valueTest({
					status:204,
					location:'/colors/red/description',
					length:jpath.either(0,null,undefined,'')
				})({
					status:response.status,
					location:response.headers.get('location'),
					length	:response.headers.get('Content-Length')
				});
			});	
			
		}

		if(1){//Authorization & concurrency tests
			await resetStorage();//empty the storage
			await asyncAssertFalse('Testing GET after external change',async function(){	
				const res=await fetch( `${local_server_addr}/colors` ,{
					method	:'GET',
				});
				return (await res.text()!='{}') && resStatusIfNot(res,200);
			});
			
			
			await asyncAssertFalse('Testing PUT with authorization & concurrency  check',
				expOutcome=>{
					['red','blue','green'].forEach(color=>{
						expOutcome[color].private=(color=='red')||undefined;
						expOutcome[color].public =true;
					});
				},
				async function(){	
					colorAPI.authorizationCheck=(req,res,next)=>{
						const {path,query}=req[colorAPI.sRestPathAndFilter];
						switch(path[0]){
							case 'red':
								next();
								break;
							default:
								if(path[1]==='public'){
									next();
								}else{
									res.status(401).end();//unauthorized to write in anything but red, or description of any color
								}
						};
					};
					const errors=await Promise.allSettled(['red','blue','green'].flatMap((color,i)=>['private','public'].map(access=>
						fetchWithRecoveryFrom412( `${local_server_addr}/colors/${color}/${access}` ,{
							method	:'PUT',
							headers	:{'Content-Type': 'application/json','Accept': 'application/json'},
							body	:'true'
						}).then(res=>{
							const err=resStatusIfNot(res,((color=='red')||(access=='public'))?201:401);
							if(!err){
								res.text().then(text=>console.log(`${color}/${access}:"${text}"`,res.status));
							};
							return err;
						})
					)));
					colorAPI.authorizationCheck=undefined;
					return errors.some(error=>error.value)?errors:false;
				}
			);	
					
			await asyncAssertFalse('Testing POST with authorization & concurrency check',
				expOutcome=>{
					'ace'.split('').forEach(letter=>{
						expOutcome[letter]={
							id:letter,
							hex:`#${letter.repeat(6)}`,
							rgb:[1,2,3],
							hsl:[1,2,3]
						};
					});
				},
				async function(expOutcome){	
					colorAPI.authorizationCheck=(req,res,next)=>{
						const authToken=req.headers['x-auth-token'];
						switch(authToken){
							case 'a':case 'c':case 'e':
								next();
								break;
							default:
								res.status(401).end();//unauthorized to write in anything but red, or description of any color
						};
					};
					const errors=await Promise.allSettled('abcdef'.split('').map(letter=>
						fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
							method	:'POST',
							headers	:{'Content-Type': 'application/json','Accept': 'application/json', 'x-auth-token' : letter},
							body	:JSON.stringify({
								id:letter,
								hex:`#${letter.repeat(6)}`,
								rgb:[1,2,3],
								hsl:[1,2,3]
							})
						}).then(async(res)=>{
							const err=jpath.valueTest(expOutcome[letter])(await res.json()) || resStatusIfNot(res,'ace'.indexOf(letter)<0?401:201);
							return err;
						})
					));
					colorAPI.authorizationCheck=undefined;
					return errors.some(error=>error.value)?errors:false;
				}
			);	
		}

		if(1){//Prefer: respond-async tests
			await resetStorage();

			const yellow={id:'yellow',hex:'#ffff00',rgb:[255,255,0],hsl:[60,100,50]};
			await asyncAssertFalse('Testing POST with pref:respond-async',expOutcome=>{},//expOutcome doesn't have the yellow yet
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` ,{
						method	:'POST',
						headers	:{'Content-Type': 'application/json','Accept': 'application/json', 'Prefer': 'respond-async, wait=1'},
						body	:JSON.stringify(yellow)
					});
					return jpath.valueTest(yellow)(await res.json()) || resStatusIfNot(res,201) || 
						(res.headers.get('preference-applied')?.indexOf('respond-async')<0);
				}
			);
			
			await asyncAssertFalse('Testing PUT with pref:respond-async',expOutcome=>{},//expOutcome doesn't have the yellow yet
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/yellow/description` ,{
						method	:'PUT',
						headers	:{'Content-Type': 'text/plain','Accept': 'application/json', 'Prefer': 'respond-async'},
						body	:"test"
					});
					//console.log(resStatus(res),);
					return ((await res.json())!="test") || resStatusIfNot(res,201) || 
						(res.headers.get('preference-applied')?.indexOf('respond-async')<0);
				}
			);
			
			await asyncAssertFalse('Testing PATCH with pref:respond-async',expOutcome=>{},//expOutcome doesn't have the yellow yet
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/yellow` ,{
						method	:'PATCH',
						headers	:{'Content-Type': 'application/json','Accept': 'application/json', 'Prefer': 'respond-async, return=minimal'},
						body	:JSON.stringify({description:null})
					});
					//console.log(resStatus(res),res.headers.get('preference-applied'));
					return resStatusIfNot(res,204) || 
						(res.headers.get('preference-applied')?.indexOf('respond-async')<0) ||
						(res.headers.get('preference-applied')?.indexOf('return=minimal')<0);
				}
			);
			
			await asyncAssertFalse('Testing GET after post with pref:respond-async (1)',expOutcome=>{},//expOutcome doesn't have the yellow yet
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` );
					//but the run-time-dataset should have also yellow					
					return jpath.valueTest(Object.assign({yellow},expOutcome))(await res.json()) || resStatusIfNot(res,200);
				}
			);
			
			await new Promise((done)=>setTimeout(done,1500));
			
			await asyncAssertFalse('Testing GET after post with pref:respond-async (2)',expOutcome=>{
				expOutcome.yellow=yellow
			},//expOutcome doesn't have the yellow yet
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors` );
					//but the run-time-dataset should have also yellow					
					return jpath.valueTest(expOutcome)(await res.json()) || resStatusIfNot(res,200);
				}
			);
			
			
			await asyncAssertFalse('Testing MOVE with pref:respond-async',expOutcome=>{
					expOutcome.yellow=yellow;//expOutcome should't have 'other' yet
				},
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/yellow` ,{
						method	:'MOVE',
						headers	:{'Content-Type': 'text/plain','Accept': 'application/json', 'Prefer': 'respond-async, wait 1'},
						body	:'other'
					});
					return jpath.valueTest(Object.assign({},yellow,{id:'other'}))(await res.json()) || resStatusIfNot(res,200) || 
						(res.headers.get('preference-applied')?.indexOf('respond-async')<0);
				}
			);
			
			await asyncAssertFalse('Testing DELETE without pref:respond-async',expOutcome=>{
					delete expOutcome.yellow;//should clean up both the live dataset and the storage					
				},
				async function(expOutcome){	
					const res=await fetchWithRecoveryFrom412( `${local_server_addr}/colors/other` ,{
						method	:'DELETE'
					});
					return resStatusIfNot(res,204);
				}
			);


			
		}
		
		if(1){//Security regression tests (prototype pollution & inherited property access)
			await resetStorage();
			
			colorAPI.allowInherited=false;
			await asyncAssertFalse('Testing GET inherited property',async function(){	
				const res=await fetch( `${local_server_addr}/colors/red/toString/name` ,{
					method	:'GET',
				});
				return resStatusIfNot(res,404);
			});
			
			colorAPI.allowInherited=true;
			await asyncAssertFalse('Testing GET inherited property',async function(){	
				const res=await fetch( `${local_server_addr}/colors/red/toString/name` ,{
					method	:'GET',
				});
				return (await res.json()!='toString') || resStatusIfNot(res,200);
			});
		
		
			await asyncAssertFalse('Testing PUT via constructor/prototype does not pollute prototype chain',(expOutcome)=>{
				 Object.assign(expOutcome.red,JSON.parse(`{
					 "constructor":{
						 "prototype":{
							 "polluted":"polluted via constructor/prototype"
						 }
					 }
				 }`))
				},async function(){
					const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/red/constructor/prototype/polluted`,{
						method	:'PUT',
						headers	:{'Content-Type': 'application/json'},
						body	:`"polluted via constructor/prototype"`
					});
					return ({}.polluted) || resStatusIfNot(res,201);
				}
			);

			await asyncAssertFalse('Testing PUT on __proto__ path does not pollute prototype chain',(expOutcome)=>{
					Object.assign(expOutcome.green,JSON.parse(`{
						 "__proto__":{
								 "polluted":"polluted via constructor/prototype"
						 }
					 }`));
				},async function(){
				const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/green/__proto__`,{
					method	:'PUT',
					headers	:{'Content-Type': 'application/json'},
					body	:`{"polluted":"polluted via __proto__ path"}`
				});
				return ({}.polluted) || resStatusIfNot(res,201);
												 
			});

			await asyncAssertFalse('Testing PUT on __proto__ path does not pollute prototype chain',(expOutcome)=>{
					Object.assign(expOutcome.blue,JSON.parse(`{
						 "__proto__":{
								 "polluted":{
									 "marker":{
										 "__proto__":{
											 "constructor":{
												 "prototype":"polluted"
											 }
										 }
									 }
								 }
						 }
					 }`));
				},async function(){
				const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/blue/__proto__/polluted/marker`,{
					method	:'PUT',
					headers	:{'Content-Type': 'application/json'},
					body	:`{"__proto__":{
						 "constructor":{
							 "prototype":"polluted"
						 }
					 }
					}`
				});
				return ({}.polluted) || resStatusIfNot(res,201) ;
			});
			
			await resetStorage();//this will cause the next fetch to raise 412, because we are writing to the storage outside of the router
			await asyncAssertFalse('Testing PUT with null does not pollute prototype chain',(expOutcome)=>{
					Object.assign(expOutcome.red,JSON.parse(`{
						 "constructor":{
								 "prototype":{
									 "toString":null
								 }
						 }
					 }`));
				},async function(){
				const orgToString={}.toString;
				const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/red/constructor/prototype`,{
					method	:'PUT',
					headers	:{'Content-Type': 'application/json'},
					body	:`{"toString":null}`
				});
				
				return ({}.toString !== orgToString) || resStatusIfNot(res,201);
			});

			await asyncAssertFalse('Testing PATCH with null does not pollute prototype chain',(expOutcome)=>{
					//patching to null should delete colors.red.toString own property (per RFC patch to null)
				},async function(){
				const orgToString={}.toString;
				const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/red`,{
					method	:'PATCH',
					headers	:{'Content-Type': 'application/json'},
					body	:`{"toString":null}`
				});
				return ({}.toString !== orgToString) || resStatusIfNot(res,200);
			});

			await asyncAssertFalse('Testing POST does not pollute prototype chain',(expOutcome)=>{
					expOutcome.foo=JSON.parse(`{
						"id":"foo",
						"hex":"#ffa500",
						"rgb":[255,170,0],
						"hsl":[40,100,50],			
						"__proto__":{
							"polluted":"polluted via body with __proto__"
						},
						"constructor":{
							"prototype":{
								"polluted":"polluted via body with constructor.prototype"
							}
						}
					}`);
				},async function(expOutcome){
					const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors`,{
						method	:'POST',
						headers	:{'Content-Type': 'application/json'},
						body	:JSON.stringify(expOutcome.foo)
					});
					return ({}.polluted)||resStatusIfNot(res,201);
				}
			);

			await asyncAssertFalse('Testing MOVE does not pollute prototype chain',(expOutcome)=>{
					Object.defineProperty(expOutcome,'__proto__',{value:expOutcome.red,enumerable:true,writable:true,configurable:true});
					expOutcome['__proto__'].id='__proto__';
					delete expOutcome.red;
				},
				async function(){
					const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/red`,{
						method	:'MOVE',
						headers	:{'Content-Type': 'application/json'},
						body	:'"__proto__"'
					});
					return ({}.polluted) || resStatusIfNot(res,200);
				}
			);

			await asyncAssertFalse('Testing DELETE does not pollute prototype chain',()=>{},async function(){
				const orgToString=Object.prototype.toString;
				const res=await fetchWithRecoveryFrom412(`${local_server_addr}/colors/toString`,{method:'DELETE'});
				return ({}.toString !== orgToString) || resStatusIfNot(res,404);
			});

		}

		if((storageType==='./storage/file-storage.js')){//&&(runSeq===0)){
			const backupTestDir=await fs.mkdtemp(path.join(os.tmpdir(),'codemax-rest-file-storage-'));
			try{
				const dataPath=path.join(backupTestDir,'data.json');
				const currentBackupPath=`${dataPath}.bk`;
				const historyBackupPath=`${dataPath}.${new Date().toISOString().slice(0,4)}`;
				const storage=require('./storage/file-storage.js')(dataPath,{},undefined,0);
				await fs.writeFile(dataPath,JSON.stringify({version:0}));
				await storage.loadData();

				await storage.saveData(JSON.stringify({version:1}),true);
				await asyncAssertTrue('Testing .bk contains the previous file',async function(){
					const current=JSON.parse(await fs.readFile(dataPath,'utf8'));
					const backup=JSON.parse(await fs.readFile(currentBackupPath,'utf8'));
					return (current.version===1)&&(backup.version===0);
				});
				
				await asyncAssertTrue('Testing backupFreq 0 skips history files',async function(){
					try{
						await fs.access(historyBackupPath);
						return false;
					}catch(error){
						return error.code==='ENOENT';
					};
				});

				await storage.saveData(JSON.stringify({version:2}),true);
				await asyncAssertTrue('Testing .bk advances to the previous version',async function(){
					const current=JSON.parse(await fs.readFile(dataPath,'utf8'));
					const backup=JSON.parse(await fs.readFile(currentBackupPath,'utf8'));
					return (current.version===2)&&(backup.version===1);
				});

				const monthlyDataPath=path.join(backupTestDir,'monthly-data.json');
				const monthlyBackupPath=`${monthlyDataPath}.${new Date().toISOString().slice(0,7).replace('-','')}`;
				const monthlyStorage=require('./storage/file-storage.js')(monthlyDataPath,{},undefined,1);
				await fs.writeFile(monthlyDataPath,JSON.stringify({version:0}));
				await monthlyStorage.loadData();
				await monthlyStorage.saveData(JSON.stringify({version:1}),true);
				await monthlyStorage.saveData(JSON.stringify({version:2}),true);
				await asyncAssertTrue('Testing history keeps the first save in a period',async function(){
					const currentBackup=JSON.parse(await fs.readFile(`${monthlyDataPath}.bk`,'utf8'));
					const historyBackup=JSON.parse(await fs.readFile(monthlyBackupPath,'utf8'));
					return (currentBackup.version===1)&&(historyBackup.version===0);
				});

				const invalidDataPath=path.join(backupTestDir,'directory-target');
				await fs.mkdir(invalidDataPath);
				const invalidStorage=require('./storage/file-storage.js')(invalidDataPath,{},undefined,0);
				await asyncAssertTrue('Testing backup errors preserve the live path',async function(){
					let saveFailed=false;
					try{
						await invalidStorage.saveData(JSON.stringify({version:3}),true);
					}catch(error){
						saveFailed=true;
					};
					const remainsDirectory=(await fs.stat(invalidDataPath)).isDirectory();
					const temporaryFiles=(await fs.readdir(backupTestDir)).filter(name=>name.endsWith('.tmp'));
					return saveFailed&&remainsDirectory&&!temporaryFiles.length;
				});

				const newDataPath=path.join(backupTestDir,'new-data.json');
				const newStorage=require('./storage/file-storage.js')(newDataPath,{},undefined,0);
				await newStorage.loadData();
				await newStorage.saveData(JSON.stringify({version:0}),true);
				await asyncAssertTrue('Testing first save creates data without .bk',async function(){
					const current=JSON.parse(await fs.readFile(newDataPath,'utf8'));
					try{
						await fs.access(`${newDataPath}.bk`);
						return false;
					}catch(error){
						return (current.version===0)&&(error.code==='ENOENT');
					};
				});
			}finally{
				await fs.rm(backupTestDir,{recursive:true,force:true});
			};
		};
		
	}finally{
		const close=Promise.withResolvers();
		server.close(close.resolve);
		await close.promise;
		console.log('==== end of iteration ',runSeq,' =====');
	}
};

for(let i=0;i<1;i++){
	await runTests('./storage/memory-storage.js',i);
	await runTests('./storage/file-storage.js'  ,i);
}

process.exit(0);