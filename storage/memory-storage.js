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
module.exports=(name,data='')=>({//storage	
	name:name,
	data:Buffer.from(data),
	loadData:async function(){
		return this.data;
	},
	_generation:0,
	saveData:async function(data,ifGenerationMatch=true,metadata=undefined,knownStorageMetadata){
		if(ifGenerationMatch){
			console.log({ourGeneration:this._generation,usrGeneration:knownStorageMetadata})
		}
		if(ifGenerationMatch && (knownStorageMetadata!==undefined) && (knownStorageMetadata!==this._generation)){
			const error={
				code:412,
				message:`generation miss-match, storage generation:${this._generation} vs user generation:${knownStorageMetadata}`
			};
			throw error;
		};
		this.data=Buffer.from(data);	
		this._generation++;
	},
	get metadata(){
		return this._generation;
	}
});	