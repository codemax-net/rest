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
		
		loadData:async function(){
			const handle = await fs.open(path, 'r').catch((err)=>{
				if(err.code === 'ENOENT') {//file doesn't exit
					console.warn('file does not exist',path);
				}else{
					throw err;
				};				
			});
			if(!handle){
				knownGeneration=undefined;
			}else{			
				try {
					const currentGen = fmtGeneration(await handle.stat({bigint:true}));
					if((knownData===undefined)||(currentGen!==knownGeneration)){
						knownData=await handle.readFile();
					};
					knownGeneration=currentGen;
					return knownData;
				} finally {
					await handle.close();
				}	
			}			
		},
		
		saveData:async function(data,ifGenerationMatch=true,metadata=undefined){
			if(ifGenerationMatch && (knownGeneration!==undefined)){
				await fs.mkdir(lockPath);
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
					await fs.rmdir(lockPath);
				};	
			}else{
				const tempPath = `${path}.${crypto.randomUUID()}.tmp`;
				await fs.writeFile(tempPath,data,writeopt||{});
				if(backupFreq){
					const bkname=`${path}.${dateToTimestampStr(new Date(),backupFreq)}`;
					await fs.rename(path,bkname).catch(err=>console.log('cannot make backup ',bkname));
				};
				await fs.rename(tempPath,path);		
				knownData=data;//the caller is responsible of treating this data, as we are owning them
				knownGeneration=fmtGeneration(await fs.stat(path,{bigint:true}));
				this.lastModified=new Date();
			};		
		},
		
		lastModified:new Date()
	});
};	
