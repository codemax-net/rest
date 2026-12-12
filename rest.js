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


/**
	Generic JSON based RESTful backend
*/
'use strict';
const express = require('express');
const jpath = require('@codemax/jpath');

/**
	
	we don't attempt lock-read-modify-write-unlock operations
	instead we maintain our own dataset object hoping that when we call saveData with the 'ifGenerationMatch' flag,
	 we will not hit a 412 error (which implies in our spec that the datastorage was modified inbetween)
	  in that case the client has to try again later.
	 assuming that no other task is touching the file we should never hit 412 (unless the if-Unmodified-Since header is present)

**/

/**
	notice. mod 2024/03/20
	before the mod 
		'get' 		on arrays would return the not null array items  i.e. ret=dest.filter(x=>x!==null)
		'delete'	on arrays would use the delete statement on the array making an empty slot in the array 
						this would preserve the item indeces
						however since 'get' would return the not-null items, the index preservation is useless
						furthermore in combination with jpath, one would have to define the array member not just as 
							[,,pattern] but as [,,jpath.either(undefined,null,pattern)] (so that jpath allows the empty slots in the array after deletion)

	after the mod	
		'get'		returns the not null array items as before (for backwards compatibility reasons)
		'delete'	uses the array's splice method to actually delete the item (hence the item indeces are not preserved)
					
		
**/


/**
	function writeStatusAndHeaders(res,code[,phrase][,headers])
	
	workarround for google cloud balancer/nginx bug(?) of stripping away the response status phrase
		we set also a dedicated x header (x-status-phrase) with the status-phrase so that we can safely pass the message to the client
	@param res	<Response>:response object
	@param code	<number>: It accepts the status codes that are of number type.
	@param phrase	<string>: It accepts any string that shows the status message.
	@param headers <Object>: It accepts any function, array, or string.	
	@return the response object
*/
const writeStatusAndHeaders=(res,code,phrase,headers)=>{
	if(res.headersSent){
		console.warn(`can not send status code ${code}, headers are sent already (${res.statusCode})`);
		return;
	}
	//console.log(code,typeof phrase);
	if((typeof phrase==='object') && !headers){
		headers=phrase;
		phrase=undefined;
	}else
	if(typeof phrase == 'string'){
		headers=Object.assign({},headers,{'x-status-phrase':phrase})
	};
	
	if(headers){
		for (const [name, value] of Object.entries(headers)) {
			res.append(name, value);			
		}	
	};
	/*
		when phrase is an object and headers is undefined, writeHead treats the phrase as object, 
		so we can still say writeStatusAndHeaders(res,200,{myheader:'myvalue'})
	*/
	res.writeHead(code,phrase);
	return res;
};

const logRequest=(req,...rest)=>{
	if(logRequest.enabled){
		console.log({method:req.method,url:req.url,path:req.path,params:req.params,query:req.query,originalUrl:req.originalUrl});
		console.log(...rest);
	}
};

const HTTPError=function(code,message){
	this.code=code;
	this.message=message||code;
};

const makeCriticalSection=()=>{
    let pendingLock;    
    return async(task,...args)=>{		
        const lock=Promise.withResolvers();
        do{
            await pendingLock?.promise;
            if(!pendingLock){
                pendingLock=lock;
            }
        }while(pendingLock!=lock);    
        try{
            return await task(...args);				
        }finally{
            pendingLock=null;
            lock.resolve();
        }
    }
}

const makeJsonRestService=function(storageHandler,dataset,datasetValidator,datasetRootPath,authorizationCheck,allowInherited){/**
		Generates a REST service based on the provided file storage, data set, and validator.
		@param storageHandler	storage abstraction as described in './storage/file-storage.js',etc...	
		@param dataset 			initial dataset
		@param datasetValidator	Validator function of the form (value)=>dataOk?0:'error string' , or alternatively a jpath value test pattern
		@param datasetRootPath			rute path of the rest router
		@param authorizationCheck authorizationCheck route [optional]	
		@return an object(not an express router) which implements the CRUD REST operations based on the provided dataset
	*/
	console.log(storageHandler.metadata,storageHandler.lastModified);
	const err412=(req)=>`The storage was modified by another user. Refresh and try again.`;
	const storageCriticalSection=makeCriticalSection();
	const requestCriticalSection=makeCriticalSection();
	
	const requestHandler=(middleware)=>{
		return (req,res,next)=>requestCriticalSection(middleware,req,res,next);//()=>middleware(req,res,next));
	}
	
	const lastModified=({//Locally maintained modification timestamp
		update(useFileStorageTimestamp){
			this.value=(useFileStorageTimestamp && storageHandler.lastModified)?new Date(storageHandler.lastModified):new Date();
			this.header={
				'Last-Modified':this.value.toGMTString(),//this is truncated to 1sec, but the value has ms accuracy
				'x-fs-last-modified': `${storageHandler.lastModified}`,
			};
			return this;
		},
		validate(req,res){
			const h=req.get('If-Unmodified-Since');
			if(h && lastModified.value && (new Date(h) <= lastModified.value)){
				writeStatusAndHeaders(res,412, err412(req)).end();
				return true;
			}else{
				return false;
			}	
		}
	}).update(true);
	
	const validate=function(throwError,req,testDataset=dataset){/**
			Validates the currest state of the dataset, 
			@param throwError when true raise an error if the datasetValidator finds the dataset invalid
			@return the error generated by the datasetValidator 
		*/
		const baseUrl=(req?req.baseUrl:'/').slice(1);//remove the / from the start
		const error=datasetValidator(testDataset,baseUrl);
		if(throwError && error){
			throw {code:409,message:error};
		};
		return !error;
	};
	
	let on_load_ignore_ifGenerationNotMatch_flag=false;
	const load=async function(ifGenerationNotMatch){/**
			Loads the dataset from the storageHandler assuming they are a valid JSON object
			If the data are not valid, an error is thrown
			@return The new dataset
		*/
		const data=await storageHandler.loadData(!on_load_ignore_ifGenerationNotMatch_flag && ifGenerationNotMatch);
		//data===undefined 	=> no storage
		//data===null		=> nothing changed in the storage
		if(data){
			console.log('data changed externally');
			try{
				const newDataset=JSON.parse(data);
				validate(true,null,newDataset);
				console.log('dataset changed externally');
				dataset=newDataset;
				if(ifGenerationNotMatch){
					//we know for sure that an other task modified the file, our local modification detects now though
					lastModified.update();
				};
			}catch(err){
				on_load_ignore_ifGenerationNotMatch_flag=true;
				throw err;
			};	
		};
		on_load_ignore_ifGenerationNotMatch_flag=false;
		return dataset;
	};
	
	let pendingDeferredModTout;	
	const saveData=async function(metadata){/**
			Attempts to save the data to the file storage.
			*note the storageHandler is responsible to raise an error with code 412 if the file was modified by another process
		*/
		const new_data=JSON.stringify(dataset);		
		await storageCriticalSection(async()=>{
			//console.log('bof',metadata.seq);
			//we assume the dataset is validated
			try{
				await storageHandler.saveData(new_data,'ifGenerationMatch',metadata);	
			}finally{
				clearTimeout(pendingDeferredModTout);
				pendingDeferredModTout=undefined;
			}
			//console.log('eof',metadata.seq);			
		});
	};
	
	const save=async function(metadata=undefined){
		await saveData(metadata);
		lastModified.update();
	};
	
	const sNoValidationNeeded=Symbol('dataset validation done by mod');

	const applyModification=async(req,res,mod)=>{
		//if the following lines fail, we better hang the server/ exit the process because something is seriously wrong
		const backupDataset=structuredClone(dataset);
		//ok now...
		try{			
			const modResult=await mod();			
			if(modResult!==sNoValidationNeeded){
				if(modResult){//we have a dataset replacement;
					dataset=modResult;
				};
				validate('invalid data',req);
			};
			if(reqPrefersRespondAsync(req)){
				const prefs=parsePreferHeader(req);				
				const wait=(isFinite(prefs.wait)&&(prefs.wait>0))?+prefs.wait:false;
				//console.log('reqPrefersRespondAsync wait:',wait);
				if(!wait && pendingDeferredModTout){
					//console.log('reqPrefersRespondAsync wait existing deferred write timeout');
				}else{
					const metadata=getMetadata(req);									
					clearTimeout(pendingDeferredModTout);	
					pendingDeferredModTout=setTimeout(()=>{
						requestCriticalSection(async()=>{
							//console.log('deferred mod timeout fired',metadata);
							try{
								await saveData(metadata);
							}catch(e){
								console.error("deferred mod error",e);
							};
						});
					},(wait||30)*1000);	
				};
				res.set({'Preference-Applied':'respond-async'});				
			}else{
				await saveData(getMetadata(req));//sucessive loads should leave our dataset the same (the storage would return null)				
			}
			lastModified.update();		
			
		}catch(error){
			//console.log('recovering from error:',error.code,error.message);	
			dataset=backupDataset;//no need for revalidation, we assume the backupDataset is valid
			if(error.code==412){
				await load('ifGenerationNotMatch');
			}
			throw error;
		};
	}
	
	const httpStatus=(code)=>(Number.isInteger(code)&&code>=400&&code<=599)?code:500; 

	const handleWriteError=(error,res,next)=>{
		if(res.headersSent){
			return next(error);
		}
		console.error(error);
		const status=httpStatus(error.code);
		try{
			writeStatusAndHeaders(res,status,status<500?error.message:'Internal Server Error').end();
		}catch(responseError){
			next(responseError);
		}
	};
	
	const sRestPathAndFilter=Symbol('rest path and query');
	
	let reqSeqNo=0;
	const getPathAndQuery=async(req,res,next)=>{
		req.reqSeqNo=++reqSeqNo;
		try{
			if(req.method!='GET'){
				await load('ifGenerationNotMatch');	
			};
			let temp=null;
			const convertEntry=([n,v])=>{
				return [n,
					Array.isArray(v)?
						jpath.either(...v):   
					(typeof v==='object')?
						Object.fromEntries(Object.entries(v).map(convertEntry)):
					(v==''?
						(v)=>!v://truish => keep, falshy => reject
						isNaN(v)||(typeof v=='boolean')?v:+v
					)
				]
			};
			req[sRestPathAndFilter]={
				path :((datasetRootPath||'')+(req.path=='/'?'':req.path)).split('/').filter((x,i)=>i||x).map(x=>decodeURIComponent(x)),
				query:!(temp=Object.entries(req.query)).length?null:Object.fromEntries(temp.map(convertEntry))
			};
			//console.log(req.query,req[sRestPathAndFilter]);
		}catch(e){
			console.error(e.message);
			writeStatusAndHeaders(res,400, 'Bad request').end();	
		};
		if(authorizationCheck){
			let authorized=false;
			authorizationCheck(req,res,(...args)=>{
				authorized=true;
				next(...args);
			});
			if(!authorized && !res.headersSent){
				writeStatusAndHeaders(res,401, 'Authorization required').end();	
			}
		}else{
			next();
		}		
	};
	
	
	const getMetadata=(req)=>{
		const metadata={seq:req.reqSeqNo,method:req.method,path:req.path,title:req.get('x-crud-title')};
		const queryStr=JSON.stringify(req.query);
		metadata.query=queryStr.length>2?queryStr:'';
		metadata.user=req.user?req.user.id:'';
		return metadata;
	}
	
	//REST methods
	const router=express.Router();
    
	const sParsedPreferHeaderObj=Symbol();
	const sParsedPreferHeaderVal=Symbol();
    const parsePreferHeader=(req)=>{
		const prefer=req.get('prefer');
		if(!prefer){
			return;
		};
		if(req[sParsedPreferHeaderVal]===prefer){
			return req[sParsedPreferHeaderObj];
		};
		req[sParsedPreferHeaderObj]=Object.fromEntries((prefer||'').split(/,\s*/).map(p=>p.split(/=\s*/)).filter(x=>x[0]));	
		req[sParsedPreferHeaderVal]=prefer;
		return req[sParsedPreferHeaderObj];
	}
	
    const reqPrefersMinimal=(req)=>{
        return parsePreferHeader(req)?.return=='minimal';
    };
	const reqPrefersRespondAsync=(req)=>{
		const prefs=parsePreferHeader(req);
		return prefs && Object.hasOwn(prefs,'respond-async');
    };
	const safeGuardProp=(obj,prop)=>{
		if(!obj || (typeof obj != 'object')){
			console.warn(`obj is null or not an object!! can't continue down the path of ${prop}`);
			return false;
		};
		if( (!Object.hasOwn(obj,prop)) && (!allowInherited || (prop=='__proto__') || (typeof obj[prop]!='object')) ){
			//console.warn('\x1b[94m','safeGuardProto','\x1b[0m',{obj,prop});
			Object.defineProperty(obj,prop,{value:undefined,enumerable: true,configurable: true,writable: true});
		};
		return true;
	}
	
	router.get('*',getPathAndQuery,async (req,res,next)=>{/*
			when no query string is provided, a single item identified solely by the url path is returned,
			when a query string is provided by the request, it is used as filter and the method returns the list of matching items
		*/		
		try{	
			await requestCriticalSection(()=>load('ifGenerationNotMatch'));	
			const {path,query}=req[sRestPathAndFilter];
			//get we don't mind if someone want to get the value of a prototype chaing proprety... nothing to hide
			const dest =path.reduce( (root,resName)=>root && resName && (allowInherited||Object.hasOwn(root,resName)||undefined) && root[resName], dataset );
			logRequest(req,{path,query,dest});

			if((dest??null)===null){
				writeStatusAndHeaders(res,404,'Not Found').end();
				return;
			}
			if(!req.accepts('application/json')){
				writeStatusAndHeaders(res,406, 'Not Acceptable',{'content-type':'text/plain'});//report in plain text that
				res.write('application/json');//we only support application/json
				res.end();
				return;
			};
			
			if(storageHandler.lastModified){
				res.set('x-original-date',storageHandler.lastModified);
			};
			if(req.method=='HEAD'){
				writeStatusAndHeaders(res,200,Object.assign({'content-type':'application/json'},lastModified.header)).end();
				return;
			}
			
			if(reqPrefersMinimal(req)){//you never know... somebody wants to confirm the uri
				//send 204
				writeStatusAndHeaders(res,204,Object.assign({
						'Preference-Applied':'return=minimal',
						'Location'		:req.originalUrl,								
				},lastModified.header)).end();
				return;
			}
			const ret=Array.isArray(dest)?dest.filter(x=>x!==null):dest;
			
			if(query){
				//console.log(query);
				res.set(lastModified.header).json(Object.values(ret).filter(jpath.valueFilter(query)));
			}else{
				res.set(lastModified.header).json(ret);	
			};					

		}catch(error){
			console.log(error);
			writeStatusAndHeaders(res,500,'Internal Server Error').end();
		}
	});
	
	router.delete('*',getPathAndQuery,requestHandler(async (req,res,next)=>{/**
			As defined in the rfc https://www.rfc-editor.org/rfc/rfc9110#section-9.3.5
			The DELETE method requests that the origin server remove the association between the target resource and its current functionality. 
			In effect, this method is similar to the "rm" command in UNIX.
		*/
		try{		
			const {path,query}=req[sRestPathAndFilter];
			let last =path.pop();
			let part =path.slice();
			
			//follow the path buth don't divert to the inheritance tree.... 			
			let dest =path.reduce((root,resName,i)=>(part[i]=root) && resName && Object.hasOwn(root,resName) && root[resName],dataset);
			logRequest(req,{path,query,dest,last,part});
			if(!dest || !Object.hasOwn(dest,last) ){//
				writeStatusAndHeaders(res,404, 'Not Found').end();
				return;
			};
			if(query){
				writeStatusAndHeaders(res,400, 'Bad request').end();
				return;
			};
			if(lastModified.validate(req,res)){
				return;
			};
			await applyModification(req,res,async()=>{
				do{
					if(Array.isArray(dest) &&  ((+last|0)==last) ){
						dest.splice(last,1);
						if(dest.length){
							break;
						}
					}else{
						delete dest[last];	
						if(Object.keys(dest).length){
							break;
						}
					};
					dest=part.pop();
					last=path.pop();
				}while((dest!=undefined) && (last!=undefined));	
				validate('invalid data',req);
				return sNoValidationNeeded;				
			});
			writeStatusAndHeaders(res,204,lastModified.header).end();
		}catch(error){
			handleWriteError(error,res,next);
		}
	}));
	
    let putHandler=null;
	router.put('*',getPathAndQuery,requestHandler(putHandler=async(req,res,next)=>{/**
			As defined in the rfc https://www.rfc-editor.org/rfc/rfc9110#section-9.3.4 
				The PUT method requests that the state of the target resource be created or replaced 
				with the state defined by the representation enclosed in the request message content. 
			
		*/
		try{
			const {path,query}=req[sRestPathAndFilter];		
			//convert the path to a designator so that we can set dest[last]=req
			const last = path.pop();
			//"target resource be created or replaced..." thus if root[resName] doesn't exist we created it.

			const replaceDataset=!datasetRootPath && !last && !query && !path.length;
			if(query){
				writeStatusAndHeaders(res,400, 'Bad request').end();
				return;
			};
			if(!req.accepts('application/json')){//406 Not Acceptable, say to the client we can only respond with application/json
				writeStatusAndHeaders(res,406, 'Not Acceptable',{'content-type':'text/plain'});
				res.write('application/json');
				res.end();
				return;
			};
			if(!(req.is('text/plain') || req.is('application/json'))){//415 Unsupported Media Type
				writeStatusAndHeaders(res,415, 'Unsupported Media Type',{'accept': 'application/json'}).end();	
				return;
			};
			if(lastModified.validate(req,res)){
				return;
			}
			
			let statusCode=201,dest;
			await applyModification(req,res,async()=>{
				if(replaceDataset){
					statusCode=200;
					return req.body;
				}else{
					dest = last && path.reduce((root,resName)=>safeGuardProp(root,resName) && (root[resName]||={}),dataset);
					if(!dest){
						//console.warn('error path',{path,last,dataset});
						throw new HTTPError(404,'Not found');
					};		
					logRequest(req,{path,query,dest,last,dataset});
					//the designator is dest[last] ;-)					
					if(Object.hasOwn(dest,last)){
						//console.log('>>:::200:::',dest,last,typeof dest);
						statusCode=200;
						dest[last]=req.body;
					}else{
						safeGuardProp(dest,last);
						//console.log('>>:::201:::',dest,last,typeof dest);
						dest[last]=req.body;
					};
				};
				validate('invalid data',req);
				return sNoValidationNeeded;
			});
			
			//rfc7240 
			if(reqPrefersMinimal(req)){
				//send 204
				writeStatusAndHeaders(res,204,Object.assign({
						'Preference-Applied':'return=minimal',
						'Location'		:req.originalUrl,								
				},lastModified.header)).end();
			}else{//assume representation is requested
			   if(statusCode==201){//RFC 9110 15.3.2: identify the created resource
					res.set({'Location':req.originalUrl});
			   };
			   res.set(lastModified.header).status(statusCode).json(replaceDataset?dataset:dest[last]);//return dest[last] because validate might change the data
			};
		}catch(error){
			handleWriteError(error,res,next);
		};
	}));
    
    
	router.post('*',getPathAndQuery,requestHandler(async (req,res,next)=>{/**
		As defined in https://www.rfc-editor.org/rfc/rfc9110#section-9.3.3
		The POST method requests that the target resource process the representation enclosed in the request according to the resource's own specific semantics. 
			...Creating a new resource that has yet to be identified by the origin server and 
			...Appending data to a resource's existing representation(s).
		
		We expect the designator to be an array
			If the posted item has an "id", we check it for uniquenesss before appending the item in the designator array.
	*/
		try{
			const {path,query}=req[sRestPathAndFilter];
			if(query){
				writeStatusAndHeaders(res,400, 'Bad request').end();
				return;
			};
			if(!req.accepts('application/json')){//406 Not Acceptable
				writeStatusAndHeaders(res,406, 'Not Acceptable',{'content-type':'text/plain'});
				res.write('application/json');
				res.end();
				return;
			}
			if(!(req.is('text/plain') || req.is('application/json'))){//415 Unsupported Media Type
				writeStatusAndHeaders(res,415, 'Unsupported Media Type',{'accept': 'application/json'}).end();	
				return;
			}
			if(lastModified.validate(req,res)){
				return;
			};		
			
			const dest =path.reduce( (root,resName)=>root && resName && Object.hasOwn(root,resName) && root[resName], dataset);
			logRequest(req,{path,query,dest,body:req.body});
			if(!dest){//404 Not Found
				writeStatusAndHeaders(res,404, 'Not Found').end();
				return;
			};
			
			if(!Array.isArray(dest)){//405 Method Not Allowed
				if(req.body===null){
					writeStatusAndHeaders(res,409, 'The entity must have an non-null value').end();	
					return;
				}else
				if(Object.hasOwn(dest,req.body.id)){//409 Conflict
					writeStatusAndHeaders(res,409, 'A resource with this id already exists').end();
					return;	
				};
			};
			
			let id,location=null;
			await applyModification(req,res,async()=>{
				if(Array.isArray(dest)){
					id=dest.push(req.body)-1;	
				}else{
					Object.defineProperty(dest,req.body.id,{value:req.body,enumerable:true,configurable:true,writable:true});
					id=req.body.id;
				};
				validate('invalid data',req);		
				if(dest[id=(req.body.id??id)]===req.body){
					location=req.baseUrl+req.path+(req.path.endsWith('/')?'':'/')+encodeURIComponent(id);					
				};
				//req.body.others=Object.keys(dataset).join('');				
				return sNoValidationNeeded;
			});
			
			if(reqPrefersMinimal(req)){//rfc7240: minimal response keeps 201 + Location (the RFC's own example)
				res.set(
					Object.assign({'Preference-Applied':'return=minimal'},lastModified.header,location && {location})
				).status(location?201:204).end();
			}else{
				res.set(Object.assign({},lastModified.header,location && {location})).status(location?201:204);
				if(location){
					res.json(dest[id]);//return dest[req.body.id] instead of req.body, because the validation might change the data (who knows...)
				};
				res.end();
			}
		}catch(error){
			handleWriteError(error,res,next);
		}
	}));
	
	const patchObjectProps=(obj,props)=>{
		Object.entries(props).forEach(([k,p])=>{
			//patch obj[k] with the value(s) of p
			safeGuardProp(obj,k);//first make sure that we can work with "__proto__"
			const isOwnProp=Object.hasOwn(obj,k);//
			if(p===null){//deletion
				if(isOwnProp){
					delete obj[k];
				};
				return;
			};
			if(!isOwnProp){
				/*consider the case where 
					obj={
						[inherited k]:{
							prop1:1
						}
					}
				  and 
				   p={
					   prop2:2
				   }
				
				  if we force that obj has its own obj[k], then after patch we will have 
					  obj={[k]:{prop2:1}}, i.e. we loose access to prop1!
				  if we don't force it, then after patch we will have
					  obj={
							[inherited k]:{
								prop1:1,
								prop2:2
							}
						}
					i.e. now the prototype of obj will have also a property prop2!
				  
				  thus we end up with an ambiquity in both cases,
				  so we better raise an enception....
				*/
				throw new HTTPError(409,'conflict - patching not own property');
			};			
			const q=obj[k];
			if(p && q && (typeof p == 'object') && (typeof q== 'object') && !Array.isArray(p)){				
				patchObjectProps(obj[k],p);
			}else{
				//but then do we allow patching ancestors?
				obj[k]=p;
				//Object.defineProperty(obj,k,{value:p,enumerable:true,writable:true,configurable:true});
			};
		})
	};

	
	router.patch('*',getPathAndQuery,requestHandler(async (req,res,next)=>{/**
			patches one or more items
			when no query string is provided a single item identified solely by the url path is patched,
				and the method returns the updated item data
			when a query string is provided by the request it is used as filter to identify the designators
				and the method returns the array of the afftected items data
		*/
		try{
			if((typeof req.body !=='object')||(req.body===null)){
				return await putHandler(req,res,next);
			};
			const {path,query}=req[sRestPathAndFilter];
			
			const dest =path.reduce( (root,resName)=>root && resName && Object.hasOwn(root,resName) && root[resName], dataset);
			logRequest(req,{path,query,dest});
			//console.log('dest array found:',dest && Array.isArray(dest),'dest is ',tableName,'=',dest==table);
			if(!dest){//404 Not Found
				writeStatusAndHeaders(res,404, 'Not Found').end();
				return;
			};
			if(!req.accepts('application/json')){//406 Not Acceptable
				writeStatusAndHeaders(res,406, 'Not Acceptable',{'content-type':'text/plain'});
				res.write('application/json');
				res.end();
				return;
			};
			if(!(req.is('text/plain') || req.is('application/json'))){//415 Unsupported Media Type
				writeStatusAndHeaders(res,415, 'Unsupported Media Type',{'accept': 'application/json'}).end();	
				return
			};
			if(lastModified.validate(req,res)){
				return;
			};
			//console.log('patch',req.query);
			const items=query?Object.values(dest).filter(jpath.valueFilter(query)):null;
			await applyModification(req,res,async()=>{
				if(items){//we are patching multiple of items (non standard)
					console.warn('non-standard PATCH on multiple items');
					items.forEach(item=>{
						//Object.assign(item,req.body)
						patchObjectProps(item,req.body);
					});
				}else{//we are patching the destination object
					//Object.assign(dest,req.body);
					patchObjectProps(dest,req.body);
				};
				validate('invalid data',req);
				return sNoValidationNeeded;
			});
			
			//rfc7240 
			if(reqPrefersMinimal(req)){
				//send 204
				writeStatusAndHeaders(res,204,Object.assign({
					'Preference-Applied':'return=minimal',
					'Location':req.originalUrl,
				},lastModified.header)).end();
			}else{
				//assume representation is required
				res.set(lastModified.header).status(200).json(items||dest);//return the affected item(s) after the patch
			};
		}catch(error){
			handleWriteError(error,res,next);
		}
	}));
	
	router.move('*',getPathAndQuery,requestHandler(async (req,res,next)=>{/**
			Non-standard
				change the "id" of the resource
			
		*/
		//we must use the original request url because express seems to decode the uri components and then apply the regEx
		try{
			const {path,query}=req[sRestPathAndFilter];
			const last =path.pop();		
					
			const dest  =path.reduce( (root,resName)=>root && resName && Object.hasOwn(root,resName) && root[resName], dataset);
			logRequest(req,{path,query,dest});
			if(!dest){//404 Not Found
				writeStatusAndHeaders(res,404, 'Not Found');  
				res.end();
				return;
			};
			if(query){
				writeStatusAndHeaders(res,400, 'Bad request').end();
				return;
			};		
			if(!req.accepts('application/json')){//406 Not Acceptable, say to the client we can only respond with application/json
				writeStatusAndHeaders(res,406, 'Not Acceptable',{'content-type':'text/plain'});
				res.write('application/json');
				res.end();
				return;
			};
			if(!(req.is('text/plain') || req.is('application/json'))){//415 Unsupported Media Type
				writeStatusAndHeaders(res,415, 'Unsupported Media Type',{'accept': 'application/json, text/plain'});
				res.end();	
				return;
			};
			if(lastModified.validate(req,res)){
				return;
			};
			const newId=(typeof req.body == 'string')?req.body:(req.body && Object.hasOwn(req.body,'id') && req.body.id);
			if(!newId){//409 Conflict
				writeStatusAndHeaders(res,409, 'New entity id must be specified').end();
				return;					
			}else
			if(Array.isArray(dest)){//405 Method Not Allowed
				writeStatusAndHeaders(res,405, 'Method not allowed').end();
				return;				
			}else
			if(Object.hasOwn(dest,newId)){//409 Conflict
				writeStatusAndHeaders(res,409, 'A resource with this id already exists',{'content-type':'application/json'}).end();
				return;	
			};
			
			await applyModification(req,res,async()=>{
				if(typeof req.body == 'string'){
					//we assume that the validator will fix the id property of the destination as needed	
				}else{
					//dest[dest[last].id=newId]=dest[last];	
					safeGuardProp(dest,last);						
					Object.defineProperty(dest[last],'id',{value:newId,enumerable:true,writable:true,configurable:true});																	
				}
				safeGuardProp(dest,last);
				if(!Object.hasOwn(dest,last)){
					throw new HTTPError(405,'method not allowed on inherited entries')
				};
				safeGuardProp(dest,newId);
				dest[newId]=dest[last];
				delete dest[last];
				validate('invalid data',req);
				return sNoValidationNeeded;
			});
			
			res.set(lastModified.header).status(200).json(dest[newId]);
		}catch(error){
			handleWriteError(error,res,next);
		}
	}));
	router.load=load;
	router.validate=validate;
	router.save=save;
	router.lastModified=lastModified;
	router.sRestPathAndFilter=sRestPathAndFilter;
	
	Object.defineProperty(router,'authorizationCheck',{
		get() {
			return authorizationCheck;
		},
		set(value) {
			if((value===undefined)||(typeof value==='function')){				
				authorizationCheck = value;
			}else{
				throw new Error("authorizationCheck must be an express route function!");
			}
		},		
	});
	Object.defineProperty(router,'datasetRootPath',{
		get() {
			return datasetRootPath;
		},
		set(value) {
			datasetRootPath = value??'';
		},		
	});
	Object.defineProperty(router,'allowInherited',{
		get() {
			return allowInherited;
		},
		set(value) {
			if(value){
				console.warn('allowInherited',value);
			};
			allowInherited = !!value;
		},		
	});
	return router;//{validate,load,save,get,head,put,post,patch,move,delete:delete_};
};

module.exports=async function(storageHandler,datasetValidator,datasetRootPath='',initDataset=null,authorizationCheck=undefined,allowInherited=false){/**
		@param storageHandler	a file storage abstraction as described in './storage.js'	
		@param datasetValidator	dataset validator function of the form (value)=>dataOk?0:'error string' , or alternatively a jpath value test pattern
		@return returns the REST service for the dataset
	*/
	datasetValidator=jpath.valueTest(datasetValidator);//if the provided datasetValidator is a function then keep it, otherwise treat it as a jpath value test
	const rawData=await storageHandler.loadData();
	let dataset=rawData?JSON.parse(rawData):initDataset;
	if(!rawData){
		console.log('file storage empty, initializing dataset');
		await storageHandler.saveData(JSON.stringify(dataset));
	}
	const error=datasetValidator(dataset);
	if(!error){
		console.log('dataset',storageHandler.name,'contains valid data');
	}else
	if((typeof error=='object')&&(!datasetValidator(error))){
		console.log('dataset',storageHandler.name,'upgraded');
		dataset=error;
	}else{
		console.log('dataset',storageHandler.name,'contains INVALID data!');		
		console.error(error);
	};
	//console.log(dataset);
	return makeJsonRestService(storageHandler,dataset,datasetValidator,datasetRootPath,authorizationCheck,allowInherited);
}