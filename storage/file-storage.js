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
	Rundimental!!! use only for testing on local host
*/
const fs  = require('node:fs/promises');
const crypto= require('node:crypto');
const tsRx=/T|\:|\-/g;
const dateToTimestampStr=(date,backupFreq)=>(date??new Date()).toISOString().substr(0,19).replace(tsRx,'').substr(0,4+backupFreq*2);
/**
	backupFreq:	0:never, 1:monthly, 2:daily, 3:hour, 4:min, 5:sec
**/
module.exports=(path,readopt={},writeopt={flag:'w+'},backupFreq=3)=>{//storage	
	let knownGeneration,knownData;
	const fmtGeneration=(stats)=>`${stats.ino}-${stats.size}-${stats.mtimeNs}`;
	const lockPath = `${path}.lock`;			
	
	return ({
		name:(()=>{
			return path;
		})(),
		
		/**
			read the file data and extract the metadata available in the headers
			@param ifGenerationNotMatch 	when true return null if the file generation matches
			@return a Buffer with the file data if the file was modified, null depending on ifGenerationNotMatch, undefined if the file doesn't exist
		*/
		loadData:async function(ifGenerationNotMatch){
			const handle = await fs.open(path, 'r').catch((err)=>{
				if(err.code === 'ENOENT') {//file doesn't exit
					console.warn('file does not exist',path);
				}else{
					throw err;
				};				
			});
			if(!handle){
				knownGeneration=undefined;
				return undefined;
			}else{		
				try {
					const currentGen = fmtGeneration(await handle.stat({bigint:true}));
					if(ifGenerationNotMatch && knownData && (currentGen===knownGeneration)){
						//console.log('no reload cache:',JSON.parse(knownData));
						return null;//return null (the caller should know how to handle this)
					};
					knownData=await handle.readFile();
					knownGeneration=currentGen;
					//console.log('reload data:',JSON.parse(knownData));
					return knownData;
				} finally {
					await handle.close();
				}	
			}			
		},
		
		saveData:async function(data,ifGenerationMatch=true,metadata=undefined){
			if(ifGenerationMatch && (knownGeneration!==undefined)){
				let attempt=0;
				while(1){
					try{
						if(attempt){
							const delay=attempt<10?attempt**2:(1024+Math.random()*100|0);
							await new Promise((resolve)=>setTimeout(resolve,delay));
							//console.log({attempt});
						};
						await fs.mkdir(lockPath);
						break;
					}catch(e){
						if(attempt<32){
							attempt++
						}else{
							throw e;
						}
					}
				};
				//lock aquired - no external tasks will write until we are done
				//console.log('test',metadata?.seq);
				try {					
					let currentGen;
					try{
						currentGen = fmtGeneration(await fs.stat(path,{bigint:true}));						 
						if (currentGen !== knownGeneration) {
							const error={
								code:412,
								message:`generation miss-match expected:${knownGeneration} vs actual:${currentGen}`
							};
							throw error;
						};
					}catch(err){
						if(err.code === 'ENOENT') {//file doesn't exit
							console.warn('generation match ignored(file does not exist)',path);
						}else{
							throw err;
						};
					};
					await this.saveData(data,false,metadata);
				}finally{
					//release lock
					await fs.rmdir(lockPath);
				};			
			}else{
				//console.log('write',metadata?.seq);
				const tempPath = `${path}.${crypto.randomUUID()}.tmp`;
				await fs.writeFile(tempPath,data,writeopt||{});
				if(backupFreq){
					try{
						const bkname=`${path}.${dateToTimestampStr(new Date(),backupFreq)}`;
						await fs.rename(path,bkname).catch(err=>console.warn('cannot make backup ',bkname));
					}catch(e){
						console.warn('failed to take backup to',path);
					}
				}else{
					try{
						await fs.rm(tempPath,path);	
					}catch(e){
						if(err.code === 'ENOENT'){
							console.warn(path,'does not exit');
						}else{
							throw e;//this is serious.. if we can not delete the file then it means some other process is not compliant with our lock
						}
					}
				};
				await fs.rename(tempPath,path);		
				knownData=data;//the caller should not modify anymore this data, as we are owning them
				try{
					knownGeneration=fmtGeneration(await fs.stat(path,{bigint:true}));
				}catch(e){
					console.warn(e);
					await new Promise((tout)=>setTimeout(tout,100));
					knownGeneration=fmtGeneration(await fs.stat(path,{bigint:true}));					
				}
				this.lastModified=new Date();
			};		
		},
		
		lastModified:new Date()
	});
};	
